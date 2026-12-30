param([Parameter(Mandatory)][string]$Archive,[string]$Previous,[switch]$Production)
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$zip=[IO.Compression.ZipFile]::OpenRead((Resolve-Path $Archive).Path)
try {
    $item=$zip.GetEntry('SWT/SWT.exe')
    $mem=[IO.MemoryStream]::new()
    $item.Open().CopyTo($mem)
    . ./release/verify-mode.ps1
    if ($Production) {
        if (!(Test-SwtProductionProgram $mem.ToArray())) {throw '需要正式版程序'}
        if (!(Test-Path build/manifest.sha256)) {throw '请先打包并核对清单'}
        $records=Get-Content build/manifest.sha256
        if ($zip.Entries.Count -ne $records.Count) {throw '包内容变化'}
        $expected=@{}
        foreach ($line in $records) { $hash,$file=$line -split '  ',2; $expected[$file]=$hash }
        foreach ($entry in $zip.Entries) {
            $stream=$entry.Open()
            try {if ((Get-FileHash -InputStream $stream).Hash -ne $expected[$entry.FullName]) {throw '内容变化'}}
            finally {$stream.Dispose()}
            $expected.Remove($entry.FullName)
        }
        if($expected.Count -or !$zip.GetEntry('SWT/COPYING') -or !$zip.GetEntry('SWT/LICENSE.md')) { throw '分发清单不完整' }
    } elseif (!(Test-SwtOfflineProgram $mem.ToArray())) {throw 'Only isolated payloads are accepted'}
} finally {$zip.Dispose()}
$common=@('/nologo','/utf8output','/codepage:65001','/platform:x64','/warnaserror+','/r:System.Windows.Forms.dll',
    '/r:System.Drawing.dll','/r:System.IO.Compression.dll')
if ($Production) { $common+='/define:PRODUCTION' }
if (Test-Path dist/SWT-Setup.exe) {throw '请使用全新构建目录，保留旧安装包。'}
& $compiler @common /target:winexe /optimize+ /out:dist\SWT-Setup.exe /win32icon:assets\swt.ico "/resource:$Archive,payload" release\Installer.cs src\ProductVersion.cs
if ($LASTEXITCODE) {throw 'Installer compilation failed'}
if ($Previous) {
    $source=(Get-ChildItem src -Filter '*.cs' | Where-Object Name -notin 'Desktop.cs','Bridge.cs').FullName
    & $compiler @common /define:INSTALL_TEST /out:build\InstallTests.exe /r:System.Xml.Linq.dll /r:System.Web.Extensions.dll /r:build\YamlDotNet.dll @source release\Installer.cs tests\InstallTests.cs
    if ($LASTEXITCODE) {throw 'Test compilation failed'}
    & ./build/InstallTests.exe $Previous $Archive
    if ($LASTEXITCODE) {throw 'Installation rehearsal failed'}
}
Get-FileHash dist/SWT-Setup.exe
