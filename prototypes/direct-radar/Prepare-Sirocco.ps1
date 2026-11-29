param([string]$Assets = (Join-Path $PSScriptRoot '../../Assets'))
$ErrorActionPreference = 'Stop'
$html = [IO.File]::ReadAllText((Join-Path $Assets 'radar-map.html'))
$states = [IO.File]::ReadAllText((Join-Path $Assets 'us-states.geo.json'))
$utf8 = New-Object Text.UTF8Encoding($false)
$head = '<head>'
$boot = 'loadRadar();' + [Environment]::NewLine + '</script>'
if (!$html.Contains($head) -or !$html.Contains($boot)) {
    # The checked-in HTML may use LF on Windows.
    $boot = "loadRadar();`n</script>"
    if (!$html.Contains($head) -or !$html.Contains($boot)) { throw 'Could not find the shared radar HTML startup' }
}
$html=$html.Replace($head, $head + '<script src="us-boundaries.js"></script><script src="sirocco-browser.js"></script>')
# Sirocco returns HTML when a query string is present. The native renderer only appends
# this suffix to its local cache URLs.
$html=$html.Replace("RADAR_CACHE_PREFIX + data.file + '?t=' + data.time", 'RADAR_CACHE_PREFIX + data.file')
$html=$html.Replace($boot, @'
const previewKey = new URLSearchParams(location.search).get('region') || 'USA';
const previewStateName = StateNames[previewKey];
if (previewStateName) handleStateClick(previewKey, previewStateName);
else selectRegion(usa, usByKey.get(previewKey) || conus);
</script>
'@)
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'us-boundaries.js'), 'window.__US_STATES_GEOJSON__ = '+$states+';', $utf8)
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'sirocco-map.html'), $html, $utf8)
