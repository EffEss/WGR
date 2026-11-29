param([switch]$Watch, [switch]$EuropeHistory)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -Path (Join-Path $PSScriptRoot 'Grid.cs')
$cacheDir = Join-Path $PSScriptRoot 'observations'
[void][IO.Directory]::CreateDirectory($cacheDir)
$ascii = [Text.Encoding]::ASCII
$client = New-Object Net.WebClient
$noaa = 'https://noaa-mrms-pds.s3.amazonaws.com'
$europe = @('https://object-store.os-api.cci1.ecmwf.int/openradar-24h-backup',
            'https://s3.waw3-1.cloudferro.com/openradar-24h')
$regions = @('CONUS','EUROPE','CARIB','HAWAII','ALASKA','GUAM')
function Write-Atomic($path, $content) {
    $part = $path + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
    [IO.File]::WriteAllText($part,$content,$ascii)
    if ([IO.File]::Exists($path)) { [IO.File]::Replace($part,$path,[System.Management.Automation.Language.NullString]::Value) }
    else { [IO.File]::Move($part,$path) }
}
function Get-Scans($region, [datetime]$since, [datetime]$until) {
    $hosts = if ($region -eq 'EUROPE') { $europe } else { @($noaa) }
    foreach ($base in $hosts) {
        $items = @()
        try {
            for ($day=$since.Date; $day -le $until.Date; $day=$day.AddDays(1)) {
                $prefix = if ($region -eq 'EUROPE') { $day.ToString('yyyy/MM/dd')+'/OPERA/COMP/' }
                    else { $region+'/MergedReflectivityQCComposite_00.50/'+$day.ToString('yyyyMMdd')+'/' }
                $token = ''
                do {
                    [xml]$xml = $client.DownloadString($base+'?list-type=2&prefix='+$prefix+$token)
                    foreach ($entry in $xml.ListBucketResult.Contents) {
                        if (!$entry) { continue }
                        $key = [string]$entry.Key
                        if ($key -match 'OPERA@(\d{8})T(\d{4})@0@DBZH\.tiff$') { $stamp=$Matches[1]+$Matches[2]+'00' }
                        elseif ($key -match '_(\d{8})-(\d{6})\.grib2\.gz$') { $stamp=$Matches[1]+$Matches[2] }
                        else { continue }
                        $date=[datetime]::SpecifyKind([datetime]::ParseExact($stamp,'yyyyMMddHHmmss',$null),'Utc')
                        if ($date -ge $since -and $date -le $until) {
                            $items += [pscustomobject]@{date=$date; id=$region+'-'+$stamp; url=$base+'/'+$key}
                        }
                    }
                    $token = if ($xml.ListBucketResult.NextContinuationToken) {
                        '&continuation-token='+[uri]::EscapeDataString($xml.ListBucketResult.NextContinuationToken)
                    } else { '' }
                } while ($token)
            }
        } catch { Write-Warning "$region listing failed on $base" }
        if ($items.Count) { return $items | Sort-Object date }
    }
}
function Save-Scan($region,$scan) {
    $meta=Join-Path $cacheDir ($scan.id+'.json')
    $needsPreview = $region -eq 'EUROPE'
    $hasPreview = [IO.File]::Exists((Join-Path $cacheDir ($scan.id+'-4.js')))
    if ([IO.File]::Exists($meta) -and (!$needsPreview -or $hasPreview)) {
        return Get-Content -Raw -LiteralPath $meta | ConvertFrom-Json
    }
    $source=$client.DownloadData($scan.url)
    $grid=if ($region -eq 'EUROPE') { [RadarGrid]::Europe($source) } else { [RadarGrid]::Noaa($source) }
    $steps = if ($needsPreview) { @(1,4,8) } else { @(1,8) }
    foreach ($step in $steps) {
        if ([IO.File]::Exists((Join-Path $cacheDir ($scan.id+'-'+$step+'.js')))) { continue }
        if ($step -eq 1) { $bytes=$grid.cells } else { $bytes=$grid.Reduced($step) }
        $key=$scan.id+'-'+$step
        Write-Atomic (Join-Path $cacheDir ($key+'.js')) ("receiveGrid('$key','"+[RadarGrid]::Packed($bytes)+"');")
    }
    $record=[ordered]@{id=$scan.id; utc=$scan.date.ToString("yyyy-MM-ddTHH:mm:ssZ"); region=$region; source=$scan.url;
        width=$grid.width;height=$grid.height;dx=$grid.dx;dy=$grid.dy;west=$grid.west;north=$grid.north;projection=$grid.projection}
    Write-Atomic $meta ($record|ConvertTo-Json -Compress)
    return $record
}
function Update-Capture {
    $now=[datetime]::UtcNow
    $scans=@{}
    foreach ($region in $regions) { $scans[$region]=@(Get-Scans $region $now.AddMinutes(-65) $now) }
    $aligned=@($scans.EUROPE | Where-Object { $_.date -ge $now.AddMinutes(-20) })
    $end=if ($aligned.Count) { $aligned[-1].date } else { $now.Date.AddMinutes(5*[math]::Floor($now.TimeOfDay.TotalMinutes/5)) }
    $ticks=@()
    $saved=@{}
    for ($i=9;$i -ge 0;$i--) {
        $time=$end.AddMinutes(-5*$i)
        $layers=@()
        foreach ($region in $regions) {
            $candidates=@($scans[$region] | Where-Object { $_.date -le $time -and $_.date -gt $time.AddMinutes(-3) })
            if (!$candidates.Count) { continue }
            $scan=$candidates[-1]
            try {
                if (!$saved.ContainsKey($scan.id)) { $saved[$scan.id]=Save-Scan $region $scan }
                $layers += $saved[$scan.id]
            } catch { Write-Warning ($scan.id+': '+$_.Exception.Message) }
        }
        if ($layers.Count) { $ticks += [ordered]@{time=$time.ToString("yyyy-MM-ddTHH:mm:ssZ");layers=$layers} }
    }
    if (!$ticks.Count) { throw 'No recent observations. Previous capture was retained.' }
    $manifest=[ordered]@{created=$now.ToString("yyyy-MM-ddTHH:mm:ssZ");ticks=$ticks}
    Write-Atomic (Join-Path $cacheDir 'timeline.js') ('window.radarTimeline='+($manifest|ConvertTo-Json -Depth 6 -Compress)+';')
    # Retain a grace window for open viewers. Only expire files generated by this script.
    Get-ChildItem -LiteralPath $cacheDir -File | Where-Object {
        $_.Name -match '^(CONUS|EUROPE|CARIB|HAWAII|ALASKA|GUAM)-\d{14}(-[148]\.js|\.json)$' -and
        $_.LastWriteTimeUtc -lt $now.AddHours(-3)
    } | ForEach-Object { [IO.File]::Delete($_.FullName) }
    Write-Output ("Saved {0} time steps, {1} source grids through {2:u}" -f $ticks.Count,$saved.Count,$end)
}
function Update-EuropeHistory {
    $now = [datetime]::UtcNow
    $scans = @(Get-Scans 'EUROPE' $now.AddMinutes(-145) $now)
    if (!$scans.Count) { throw 'No OPERA observations found. Previous Europe history was retained.' }
    $since = $scans[-1].date.AddHours(-2)
    $ticks = @(
        foreach ($scan in $scans) {
            if ($scan.date -lt $since) { continue }
            try {
                $layer = Save-Scan 'EUROPE' $scan
                [ordered]@{time=$layer.utc; layers=@($layer)}
            } catch { Write-Warning ($scan.id+': '+$_.Exception.Message) }
        }
    )
    if (!$ticks.Count) { throw 'No readable OPERA frames. Previous Europe history was retained.' }
    Write-Atomic (Join-Path $cacheDir 'europe-timeline.js') ('window.europeTimeline='+(ConvertTo-Json -InputObject $ticks -Depth 5 -Compress)+';')
    Write-Output ("Saved {0} Europe scans from {1} through {2}" -f $ticks.Count,$ticks[0].time,$ticks[-1].time)
}
do {
    try {
        if ($EuropeHistory) { Update-EuropeHistory } else { Update-Capture }
    } catch { if (!$Watch) { throw }; Write-Warning $_.Exception.Message }
    if ($Watch) { Start-Sleep -Seconds 300 }
} while ($Watch)
