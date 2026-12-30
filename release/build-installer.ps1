param([Parameter(Mandatory)][string]$Archive,[string]$Previous)
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$zip=[IO.Compression.ZipFile]::OpenRead((Resolve-Path $Archive).Path)
try {
    $item=$zip.GetEntry('SWT/SWT.exe')
    $mem=[IO.MemoryStream]::new()
    $item.Open().CopyTo($mem)
    . ./release/verify-mode.ps1
    if (!(Test-SwtOfflineProgram $mem.ToArray())) {throw 'Only isolated payloads are accepted'}
} finally {$zip.Dispose()}
$common=@('/nologo','/utf8output','/codepage:65001','/platform:x64','/warnaserror+','/r:System.Windows.Forms.dll',
    '/r:System.Drawing.dll','/r:System.IO.Compression.dll')
& $compiler @common /target:winexe /optimize+ /out:dist\SWT-Setup.exe /win32icon:assets\swt.ico "/resource:$Archive,payload" release\Installer.cs
if ($LASTEXITCODE) {throw 'Installer compilation failed'}
if ($Previous) {
    $source=(Get-ChildItem src -Filter '*.cs' | Where-Object Name -notin 'Desktop.cs','Bridge.cs').FullName
    & $compiler @common /define:INSTALL_TEST /out:build\InstallTests.exe /r:System.Xml.Linq.dll /r:System.Web.Extensions.dll /r:build\YamlDotNet.dll @source release\Installer.cs tests\InstallTests.cs
    if ($LASTEXITCODE) {throw 'Test compilation failed'}
    & ./build/InstallTests.exe $Previous $Archive
    if ($LASTEXITCODE) {throw 'Installation rehearsal failed'}
}
Get-FileHash dist/SWT-Setup.exe
