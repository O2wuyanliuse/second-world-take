# Export reviewed source only. Worktree and Git history stay untouched.
param([Parameter(Mandatory)][ValidatePattern('^[\p{L}\p{N}._-]+\.zip$')][string]$Archive,
      [string]$Directory = 'build')
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    & node tests/repository.mjs
    if ($LASTEXITCODE) { throw 'Source checks failed' }
    $files = Get-Content release/source-files.txt
    New-Item -ItemType Directory -Force $Directory | Out-Null
    $destination = Join-Path (Resolve-Path -LiteralPath $Directory).Path $Archive
    $zip = [IO.Compression.ZipFile]::Open($destination, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($file in $files) {
            $path = (Resolve-Path -LiteralPath $file).Path
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $path, $file) | Out-Null
        }
    } finally { $zip.Dispose() }
    $check = [IO.Compression.ZipFile]::OpenRead($destination)
    try {
        if (Compare-Object $files $check.Entries.FullName -CaseSensitive) { throw 'Unexpected archive entries' }
        foreach ($entry in $check.Entries) {
            $stream = $entry.Open()
            try { $digest = (Get-FileHash -InputStream $stream).Hash } finally { $stream.Dispose() }
            if ($digest -ne (Get-FileHash -LiteralPath $entry.FullName).Hash) { throw "Source changed $($entry.FullName)" }
        }
        Write-Output "PASS $($files.Count) reviewed source paths and matching bytes"
    } finally { $check.Dispose() }
    Get-FileHash -LiteralPath $destination
} finally { Pop-Location }
