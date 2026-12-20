$ErrorActionPreference = "Stop"
python "$PSScriptRoot/prepare.py"
if ($LASTEXITCODE -ne 0) { throw "Globe packaging failed." }
