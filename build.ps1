param(
    [ValidateSet("x64", "x86", "arm64")]
    [string]$Arch = "x64",
    [switch]$Classic
)
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$out = "$root\out"
if ($Classic) { $out = "$out\classic" }
elseif ($Arch -ne "x64") { throw "Drizzle Worldwide requires the x64 build." }

$wv2Ver = "1.0.4402.50"
$wv2Dir = "$root\deps\Microsoft.Web.WebView2.$wv2Ver"
$loader = "$wv2Dir\build\native\$Arch\WebView2LoaderStatic.lib"
if (!(Test-Path -LiteralPath $loader) -or !(Test-Path -LiteralPath "$wv2Dir\build\native\include\WebView2.h")) {
    Write-Host "Downloading WebView2 SDK $wv2Ver" -ForegroundColor Cyan
    $null = New-Item -Path "$root\deps" -ItemType Directory -Force
    $zip = "$root\deps\webview2-$wv2Ver.zip"
    try {
        Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$wv2Ver/microsoft.web.webview2.$wv2Ver.nupkg" -OutFile $zip
        if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne "ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b") {
            throw "Unexpected WebView2 package checksum"
        }
        Expand-Archive -LiteralPath $zip -DestinationPath $wv2Dir -Force
    } finally {
        Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue
    }
}

$null = New-Item -Path $out -ItemType Directory -Force
if (!$Classic) {
    python "$root\prototypes\direct-radar\windows\build.py" --output "$out\Drizzle.exe"
    if ($LASTEXITCODE -ne 0) { throw "Drizzle Worldwide compilation failed" }
} else {
    $wv2Inc = "$wv2Dir\build\native\include"

    # Find MSVC
    $vsWhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
    $vsPath = & $vsWhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null
    if (-not $vsPath) { Write-Error "Visual Studio with C++ not found"; exit 1 }

    # Import the VS developer environment
    $vcvars = Join-Path $vsPath "VC\Auxiliary\Build\vcvarsall.bat"
    $envBlock = cmd /c "`"$vcvars`" $Arch >nul 2>&1 && set" 2>$null
    foreach ($line in $envBlock) {
        if ($line -match '^([^=]+)=(.*)$') {
            [Environment]::SetEnvironmentVariable($matches[1], $matches[2], "Process")
        }
    }

    # Compile
    Write-Host "Compiling Drizzle Classic ($Arch)" -ForegroundColor Cyan

    # Compile resource (icon + embedded assets)
    $resFile = ""
    if (Test-Path "$root\Assets\radar.ico") {
        # Compress assets with XPRESS_HUFF (algorithm 4) — format: [4-byte original size][compressed data]
        foreach ($asset in @("radar-map.html", "us-states.geo.json")) {
            $raw = [IO.File]::ReadAllBytes("$root\Assets\$asset")
            $compPtr = [IntPtr]::Zero
            Add-Type -TypeDefinition "using System;using System.Runtime.InteropServices;public class XComp{[DllImport(`"cabinet.dll`")]public static extern bool CreateCompressor(int a,IntPtr b,out IntPtr h);[DllImport(`"cabinet.dll`")]public static extern bool Compress(IntPtr h,byte[] s,int sl,byte[] d,int dl,out int sz);[DllImport(`"cabinet.dll`")]public static extern bool CloseCompressor(IntPtr h);}" -EA SilentlyContinue
            [XComp]::CreateCompressor(4, [IntPtr]::Zero, [ref]$compPtr) | Out-Null
            $buf = New-Object byte[] ($raw.Length)
            $compSz = 0
            [XComp]::Compress($compPtr, $raw, $raw.Length, $buf, $buf.Length, [ref]$compSz) | Out-Null
            [XComp]::CloseCompressor($compPtr) | Out-Null
            $header = [BitConverter]::GetBytes([uint32]$raw.Length)
            $outBytes = New-Object byte[] (4 + $compSz)
            [Array]::Copy($header, 0, $outBytes, 0, 4)
            [Array]::Copy($buf, 0, $outBytes, 4, $compSz)
            [IO.File]::WriteAllBytes("$root\Assets\$asset.compressed", $outBytes)
            Write-Host "  $asset : $($raw.Length) -> $($outBytes.Length) bytes"
        }
        rc /nologo /fo "$out\res.res" "$root\WeatherGlance.rc"
        if ($LASTEXITCODE -ne 0) { throw "Classic resource compilation failed" }
        $resFile = "$out\res.res"
    } else {
        Write-Host "  No Assets\radar.ico found, skipping resources" -ForegroundColor Yellow
    }

    # Compile + link
    # /MT = static VC runtime (no MSVCP140/VCRUNTIME140 dependency)
    # /NODEFAULTLIB:libucrt.lib + ucrt.lib = dynamic ucrt (ships with Windows 10+)
    # This avoids the ~110 KB static ucrt bloat from MSVC 19.50+
    $srcFiles = @("$root\main.cpp")
    if ($resFile) { $srcFiles += $resFile }
    cl /nologo /O1 /GL /std:c++17 /EHsc /MT `
       /I"$wv2Inc" `
       /Fo"$out\main.obj" /Fe"$out\Drizzle.exe" `
       @srcFiles `
       /link /LTCG /OPT:REF /OPT:ICF /SUBSYSTEM:WINDOWS `
       /NODEFAULTLIB:libucrt.lib ucrt.lib `
       /MANIFEST:EMBED "/MANIFESTINPUT:$root\app.manifest" `
       "$loader" user32.lib ole32.lib oleaut32.lib gdi32.lib shell32.lib shlwapi.lib advapi32.lib cabinet.lib

    if ($LASTEXITCODE -ne 0) { Write-Error "Compilation failed"; exit 1 }

    # Clean intermediate files
    Remove-Item -LiteralPath "$out\main.obj" -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath "$out\res.res" -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath "$root\Assets\radar-map.html.compressed", "$root\Assets\us-states.geo.json.compressed" -Force -ErrorAction SilentlyContinue
}

$exe = Get-Item -LiteralPath "$out\Drizzle.exe"
$version = ($exe.VersionInfo.FileVersion -split "\.")[0..2] -join "."
$zip = "$out\Drizzle_v$version.zip"
Compress-Archive -LiteralPath $exe.FullName -DestinationPath $zip -Force
Get-Item -LiteralPath $exe.FullName, $zip | Select-Object FullName, Length
