# Run page-level tests (test/unit.html, test/harness.html) in headless Chrome
# and print the results written into each page's #report element.
# Usage: pwsh -File test/run-tests.ps1   (or powershell -ExecutionPolicy Bypass -File ...)

$ErrorActionPreference = 'Stop'

$chrome = if ($env:CHROME_PATH) { $env:CHROME_PATH } else { 'C:\Program Files\Google\Chrome\Application\chrome.exe' }
if (-not (Test-Path $chrome)) { throw "Chrome not found: $chrome" }

$testDir = $PSScriptRoot
if (-not $testDir) { $testDir = Split-Path -Parent $MyInvocation.MyCommand.Path }
$results = @{}

foreach ($name in @('unit', 'harness')) {
  $tmp = Join-Path $env:TEMP ('ctx-chrome-' + [guid]::NewGuid().ToString('N'))
  $page = 'file:///' + ((Join-Path $testDir ($name + '.html')) -replace '\\', '/')
  $out = Join-Path $testDir ('out-' + $name + '.html')
  $err = Join-Path $testDir ('err-' + $name + '.log')
  $args = @(
    '--headless=new', '--disable-gpu', '--no-sandbox',
    ('--user-data-dir=' + $tmp),
    '--virtual-time-budget=15000',
    '--dump-dom', $page
  )
  Start-Process -FilePath $chrome -ArgumentList $args -NoNewWindow -Wait -PassThru `
    -RedirectStandardOutput $out -RedirectStandardError $err | Out-Null
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  $results[$name] = Get-Content $out -Raw -Encoding UTF8
}

$unitReport = [regex]::Match($results['unit'], 'id="report">([^<]*)<').Groups[1].Value
Write-Output '=== unit.html ==='
Write-Output $unitReport

$harness = $results['harness']
$report = [regex]::Match($harness, 'id="report">([^<]*)<').Groups[1].Value
$debug = [regex]::Match($harness, 'id="debug">([^<]*)<').Groups[1].Value
$nodeCount = ([regex]::Matches($harness, 'class="ctx-trans')).Count

Write-Output '=== harness.html ==='
Write-Output ('report:  ' + $report)
Write-Output ('debug:   ' + $debug)
Write-Output ('ctx-trans nodes: ' + $nodeCount)

if ($nodeCount -ne 15) { Write-Output 'UNEXPECTED: expected 15 translated nodes'; exit 1 }
if (-not ($report -match 'translated=15; failed=0')) { Write-Output 'UNEXPECTED: report mismatch'; exit 1 }
Write-Output ''
Write-Output 'Page tests passed.'
