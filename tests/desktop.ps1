# Run from an interactive Windows session after ./build.ps1 -SmokeBuild.
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
function Invoke-SwtDesktopCheck([string] $Name, [string] $Report, [string] $Expected) {
    $start = [DateTime]::UtcNow
    $process = Start-Process -FilePath ".\dist\SWT\$Name.exe" -WindowStyle Hidden -PassThru
    if (!$process.WaitForExit(45000)) { throw "$Name timeout, PID $($process.Id)" }
    if ($process.ExitCode -ne 0) {
        $errorFile = Get-Item -LiteralPath 'build/smoke-error.txt' -ErrorAction SilentlyContinue
        if ($errorFile -and $errorFile.LastWriteTimeUtc -ge $start) {
            $copy = "build/$Name-$($process.Id)-$($start.Ticks)-error.txt"
            Copy-Item -LiteralPath $errorFile.FullName -Destination $copy
            throw "$Name exit $($process.ExitCode), check $copy"
        }
        throw "$Name exit $($process.ExitCode), no fresh managed failure log"
    }
    $result = Get-Item -LiteralPath "build/$Report"
    $body = Get-Content -Raw -LiteralPath $result.FullName
    if ($result.LastWriteTimeUtc -lt $start -or !$body.Contains($Expected)) { throw "$Name failed $body" }
    Write-Output $body
}
$saved = $env:SWT_TEST_LOST_CORE
try {
    $env:SWT_TEST_LOST_CORE = '0'
    Invoke-SwtDesktopCheck StartupTest startup-test.txt 'PASS close acknowledged and draft persisted'
    $env:SWT_TEST_LOST_CORE = '1'
    Invoke-SwtDesktopCheck StartupTest startup-test.txt 'PASS retry and close without core'
    Invoke-SwtDesktopCheck Smoke smoke-result.txt 'PASS'
}
finally {
    $env:SWT_TEST_LOST_CORE = $saved
    Pop-Location
}
