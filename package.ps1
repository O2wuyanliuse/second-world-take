# Run after build.ps1. Only whitelisted desktop files may enter this archive.
param([string]$Archive = 'SWT-v1.0.0-win-x64.zip', [switch]$FirstUseTrial,[switch]$ReleaseFiles,[switch]$Production)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
# Check the compiled entry point, including when a later build replaced the executable.
. ./release/verify-mode.ps1
$isolated=Test-SwtOfflineProgram ([IO.File]::ReadAllBytes((Resolve-Path 'dist/SWT/SWT.exe')))
if ($Archive -notmatch '^[\p{L}\p{N}._-]+\.zip$') { throw '需要简单的 ZIP 文件名。' }
if (!$FirstUseTrial -and $isolated) { throw '隔离程序需要 -FirstUseTrial。' }
if ($FirstUseTrial -and !$isolated) { throw '请先用 build.ps1 -FirstUseTrial 编译隔离版。' }
if (!$FirstUseTrial -and $Archive -match 'isolated|隔离|首用') { throw '请使用 -FirstUseTrial 核对试用程序。' }
if ($Production -eq $FirstUseTrial) { throw '请选择一种构建模式。' }
if ($Production -and (!$ReleaseFiles -or !(Test-SwtProductionProgram ([IO.File]::ReadAllBytes((Resolve-Path 'dist/SWT/SWT.exe')))))) {throw '正式版需要完整的正式构建'}
if ($FirstUseTrial -and $Archive -eq 'SWT-v1.0.0-win-x64.zip'){throw '测试包请使用不同文件名。'}
$files = @(
    'YamlDotNet.dll','YamlDotNet-LICENSE.txt',
    'SWT.exe','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll',
    'WebView2Loader.dll','LICENSE.txt','NOTICE.txt'
)
$files += Get-Content release/ui-files.txt | ForEach-Object { "ui/$_" }
# Verify the manifest independently against the entire UI tree and the compiled payload.
$ui = @(Get-ChildItem ui -File -Recurse | ForEach-Object { [IO.Path]::GetRelativePath($PSScriptRoot,$_.FullName).Replace('\','/') })
$delta = Compare-Object $ui @($files | Where-Object { $_ -like 'ui/*' }) -CaseSensitive
if ($delta) { throw "UI manifest mismatch: $($delta.InputObject -join ', ')" }
foreach ($rel in $ui) {
    if ((Get-FileHash -LiteralPath $rel).Hash -ne (Get-FileHash -LiteralPath "dist/SWT/$rel").Hash) {
        throw "Stale UI output: $rel"
    }
}
foreach ($line in Get-Content docs/pdfjs.sha256) {
    $digest,$name = $line.Split(' ')
    $name = "ui/pdfjs/" + $name.Replace('.mjs','.js')
    if ((Get-FileHash -LiteralPath "dist/SWT/$name").Hash -ne $digest) { throw "PDF.js changed: $name" }
    $files += $name
}
if ($ReleaseFiles) {

    $extras=@{
        '使用与恢复.md'='release/使用与恢复.md'
        '开发与许可.md'='release/开发与许可.md'
        '样本/松岬半岛.swt'='build/松岬半岛.swt'
        '样本/鸣潮港.swt'='build/鸣潮港.swt'
        '样本/群岛夜航.swt'='build/群岛夜航.swt'
    }
    foreach($doc in 'COPYING','LICENSE.md','ASSETS.md','BRAND.md','GOVERNANCE.md'){ $extras[$doc]=$doc }
    if((Get-FileHash COPYING).Hash -ne '3972DC9744F6499F0F9B2DBF76696F2AE7AD8AF9B23DDE66D6AF86C9DFB36986'){throw 'GPL text changed'}
    $hashes=Get-Content -LiteralPath build/fiction.json -Raw | ConvertFrom-Json -AsHashtable
    $hashes+=Get-Content -LiteralPath build/atlas-fiction.json -Raw | ConvertFrom-Json -AsHashtable
    New-Item -ItemType Directory -Force dist/SWT/样本 | Out-Null
    foreach($pair in $extras.GetEnumerator()) {
        if($pair.Key.EndsWith('.swt') -and (Get-FileHash -LiteralPath $pair.Value).Hash -ne $hashes[$pair.Key.Substring(3)]) {
            throw "样本来源或内容变化，请在空构建目录重跑 journey。"
        }
        Copy-Item -LiteralPath $pair.Value -Destination ("dist/SWT/"+$pair.Key)
        $files+=$pair.Key
    }
}
$components=@{
    'Microsoft.Web.WebView2.Core.dll'='deps/sdk/lib/net462/Microsoft.Web.WebView2.Core.dll'
    'Microsoft.Web.WebView2.WinForms.dll'='deps/sdk/lib/net462/Microsoft.Web.WebView2.WinForms.dll'
    'WebView2Loader.dll'='deps/sdk/runtimes/win-x64/native/WebView2Loader.dll'
    'YamlDotNet.dll'='build/YamlDotNet.dll'
    'YamlDotNet-LICENSE.txt'='docs/YamlDotNet-LICENSE.txt'
    'LICENSE.txt'='deps/sdk/LICENSE.txt'
    'NOTICE.txt'='deps/sdk/NOTICE.txt'
}
foreach ($pair in $components.GetEnumerator()) {
    if ((Get-FileHash -LiteralPath $pair.Value).Hash -ne (Get-FileHash -LiteralPath ("dist/SWT/"+$pair.Key)).Hash) {
        throw "依赖或声明有变化 $($pair.Key)"
    }
}
$target = Join-Path $PSScriptRoot "dist/$Archive"
if (Test-Path -LiteralPath $target) { throw "已存在同名包 $Archive。旧预览包不得覆盖，请换一个名称。" }
$pack = [IO.Compression.ZipFile]::Open($target,[IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($name in $files) {
        $source = Join-Path $PSScriptRoot "dist/SWT/$name"
        if (!(Test-Path -LiteralPath $source)) { throw "Missing $name" }
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($pack,$source,"SWT/$name") | Out-Null
    }
}
finally { $pack.Dispose() }
$zip = [IO.Compression.ZipFile]::OpenRead($target)
try {
    $expected = $files | ForEach-Object { "SWT/$_" }
    if (Compare-Object $expected $zip.Entries.FullName -CaseSensitive) { throw 'Archive manifest mismatch' }
    $manifest=foreach ($entry in $zip.Entries) {
        $stream=$entry.Open()
        try { $hash=(Get-FileHash -InputStream $stream).Hash } finally { $stream.Dispose() }
        if($hash -ne (Get-FileHash -LiteralPath ("dist/"+$entry.FullName)).Hash){throw "ZIP bytes changed: $($entry.FullName)"}
        "$hash  $($entry.FullName)"
    }
    $manifest | Set-Content -Encoding utf8 build/manifest.sha256
    Write-Output "PASS $($manifest.Count) paths and hashes"
}
finally { $zip.Dispose() }
Get-FileHash -LiteralPath $target
