# Export the reviewed list only. Refuse to overwrite earlier archives.
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
node tests/repository.mjs
if ($LASTEXITCODE) {throw 'Source review failed'}
New-Item -ItemType Directory -Force dist|Out-Null
$file=Join-Path $PWD 'dist/SWT-v1.0.0-source.zip'
$files=Get-Content release/source-files.txt
$zip=[IO.Compression.ZipFile]::Open($file,'Create')
try {
    foreach ($name in $files) {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Resolve-Path -LiteralPath $name).Path,"SWT/$name")|Out-Null
    }
} finally {$zip.Dispose()}
$zip=[IO.Compression.ZipFile]::OpenRead($file)
try {
    if($zip.Entries.Count -ne $files.Count){throw 'Missing source files'}
    foreach ($item in $zip.Entries){
        $s=$item.Open()
        try {if((Get-FileHash -InputStream $s).Hash -ne (Get-FileHash -LiteralPath $item.FullName.Substring(4)).Hash){throw 'Archive mismatch'}}
        finally {$s.Dispose()}
    }
} finally {$zip.Dispose()}
Get-FileHash $file
