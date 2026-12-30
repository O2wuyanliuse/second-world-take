# A local review hook for the developer. No installation, hooksPath changes or product integration.
param([string[]]$Evidence = @(), [switch]$Candidate)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    & node tests/repository.mjs
    if ($LASTEXITCODE) { throw 'Source inventory failed' }
    if (Test-Path -LiteralPath .git) {
        & git diff --check HEAD
        if ($LASTEXITCODE) { throw 'Review whitespace changes' }
        & git diff --stat HEAD
        if ($LASTEXITCODE) { throw 'Could not summarize changed files' }
        $new = & git ls-files --others --exclude-standard
        if ($LASTEXITCODE) { throw 'Could not count untracked paths' }
        Write-Output "Untracked paths to account for: $($new.Count)"
    }
    $verified = [Collections.Generic.HashSet[string]]::new()
    $expected = @{}
    foreach ($file in Get-Content release/source-files.txt) {
        $expected[$file] = (Get-FileHash -LiteralPath $file).Hash
    }
    foreach ($run in $Evidence) {
        $root = (Resolve-Path -LiteralPath $run).Path
        foreach ($file in $expected.Keys) {
            $path = Join-Path $root $file
            if (!(Test-Path -LiteralPath $path) -or (Get-FileHash -LiteralPath $path).Hash -ne $expected[$file]) {
                throw "Review stale or missing source in $root ($file)"
            }
        }
        foreach ($entry in Get-Content -LiteralPath (Join-Path $root 'build/routes.log')) {
            if ($entry -notmatch '^([a-z0-9-]+) 0 ([1-9][0-9]*)$') { throw "Inspect browser result $entry" }
            $mode = $Matches[1]
            $count = [int]$Matches[2]
            $log = Join-Path $root "build/$mode.log"
            if (@(Select-String -LiteralPath $log -Pattern 'PASS').Count -ne $count) { throw "Recheck $log" }
            [void]$verified.Add($mode)
        }
    }
    if ($Candidate) {
        $required = @(& ./tests/browserSuites.ps1) + @('full','packaged')
        foreach ($mode in $required) {
            if (!$verified.Contains($mode)) { throw "Missing candidate evidence: $mode" }
        }
    }
    Write-Output "Matched evidence for $($verified.Count) browser runs."
    Write-Output '人工复核：逐项对照作者需求和参考，列出自行选择的行为及限制。'
    Write-Output '从空白走到重开；检查整页、失败、取消、撤销、旧数据与交付包。'
    Write-Output '说明遗漏、未测项和证据位置。此脚本不判断画面质量或代替作者验收。'
} finally {
    Pop-Location
}
