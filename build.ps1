param([switch]$TestOnly, [switch]$SmokeBuild, [switch]$Capacity, [switch]$DshProbeBuild, [switch]$FirstUseTrial,[switch]$Production)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
New-Item -ItemType Directory -Force build,deps | Out-Null
$core = @('src\Domain.cs','src\Database.cs','src\WorldStore.cs','src\Recovery.cs','src\Upgrade.cs','src\Images.cs','src\Sources.cs','src\ImportQueue.cs')
$common = @('/nologo','/utf8output','/codepage:65001','/platform:x64','/warnaserror+','/r:System.Web.Extensions.dll','/r:System.Drawing.dll')
$core += 'src\WordDocument.cs','src\Evidence.cs','src\ClaimLayers.cs','src\Candidates.cs','src\Discussions.cs','src\Branches.cs','src\Snapshots.cs','src\Removal.cs','src\AssistantPolicy.cs','src\AssistantTasks.cs','src\AcpClient.cs','src\AcpRun.cs','src\PracticeAgent.cs','src\DshHost.cs','src\DshTurns.cs','src\ToolAccess.cs'
$common += @('/r:System.IO.Compression.dll','/r:System.Xml.Linq.dll')
$yaml = 'deps\yamldotnet.16.3.0.nupkg'
if ((Get-FileHash -LiteralPath $yaml).Hash -ne 'E068BCC1243C46C8BFDFE2F27A026BFFF03CDE7C67D9F37C2CDD70BD24A9DFD4') {
    throw 'YamlDotNet package checksum mismatch'
}
$package = [IO.Compression.ZipFile]::OpenRead((Resolve-Path $yaml).Path)
try {
    [IO.Compression.ZipFileExtensions]::ExtractToFile($package.GetEntry('lib/net47/YamlDotNet.dll'),(Join-Path $PSScriptRoot 'build\YamlDotNet.dll'),$true)
} finally { $package.Dispose() }
$common += '/r:build\YamlDotNet.dll'
$core += 'src\DshModels.cs','src\ReplyStream.cs','src\TaskHistory.cs','src\GeoTasks.cs','src\GeoSamples.cs','src\Atlas.cs','src\MapStore.cs'
$core += 'src\Chronology.cs','src\Works.cs','src\Reuse.cs','src\Fusion.cs','src\Independent.cs','src\Exchange.cs','src\WorkCanvas.cs','src\Studio.cs','src\ReaderPage.cs'
$core += 'src\McpTransport.cs','src\McpProtocol.cs','src\McpRound.cs','src\AgentDirectory.cs','src\SyncFolder.cs','src\Collab.cs','src\CodexTurn.cs'
if ($DshProbeBuild) {
    & $compiler @common /out:build\DshLive.exe @core tests\DshLive.cs
    if ($LASTEXITCODE) { throw 'DSH integration test build failed' }
    return
}
& $compiler @common /define:STORE_TEST /out:build\Tests.exe @core tests\Check.cs tests\StoreTests.cs tests\Chronology.cs tests\ChronologyTests.cs tests\UpgradeTests.cs tests\ImageTests.cs tests\SourceTests.cs tests\EvidenceTests.cs tests\QueueTests.cs tests\CandidateTests.cs tests\DiscussionTests.cs tests\BranchTests.cs tests\MalformedTests.cs tests\SnapshotTests.cs tests\RemovalTests.cs tests\AssistantTests.cs tests\ToolTests.cs tests\DeliveryTests.cs tests\SwitchTests.cs tests\TaskHistoryTests.cs tests\MapTests.cs tests\WorkTests.cs tests\ReuseTests.cs tests\FusionTests.cs tests\ScopeTests.cs tests\IndependentTests.cs tests\MigrationTests.cs tests\ExchangeTests.cs tests\BindingTests.cs tests\StudioTests.cs
if ($LASTEXITCODE) { throw 'Test build failed' }
& .\build\Tests.exe
if ($LASTEXITCODE) { throw 'Tests failed' }
if ($Capacity) {
    & $compiler @common /r:System.Drawing.dll /out:build\Capacity.exe @core tests\Capacity.cs
    if ($LASTEXITCODE) { throw 'Capacity build failed' }
    & .\build\Capacity.exe
    if ($LASTEXITCODE) { throw 'Capacity check failed' }
}
if ($TestOnly) { return }

$hash = 'D035807B2AABA871E8C014759626F566E96934E6CE6F0587056EE81D5228C373'
if (!(Test-Path deps\webview2.zip)) {
    throw 'Place Microsoft.Web.WebView2 1.0.3405.78 nupkg in deps\webview2.zip (see README).'
}
if ((Get-FileHash deps\webview2.zip).Hash -ne $hash) { throw 'SDK checksum mismatch' }
Expand-Archive -LiteralPath deps\webview2.zip -DestinationPath deps\sdk -Force
$out = 'dist\SWT'
New-Item -ItemType Directory -Force "$out\ui" | Out-Null
Copy-Item -LiteralPath 'build\YamlDotNet.dll','docs\YamlDotNet-LICENSE.txt' -Destination $out
$refs = @('/r:System.Windows.Forms.dll','/r:System.Drawing.dll')
foreach ($part in 'Core','WinForms') {
    $file = "deps\sdk\lib\net462\Microsoft.Web.WebView2.$part.dll"
    $refs += "/r:$file"
    Copy-Item -LiteralPath $file -Destination $out
}
Copy-Item -LiteralPath 'deps\sdk\runtimes\win-x64\native\WebView2Loader.dll' -Destination $out
Copy-Item -LiteralPath 'deps\sdk\LICENSE.txt','deps\sdk\NOTICE.txt' -Destination $out
if ($FirstUseTrial -and $Production) { throw '正式和试用不可同时选择。' }
$trialFlags = @()
if ($Production) { $trialFlags += '/define:PRACTICE,PRODUCTION' }
if ($FirstUseTrial) { $trialFlags += '/define:PRACTICE,FIRST_USE_TRIAL' }
& $compiler @common @refs @trialFlags /target:winexe /optimize+ /out:dist\SWT\SWT.exe src\ProductVersion.cs /win32icon:assets\swt.ico @core src\Desktop.cs src\Bridge.cs
if ($LASTEXITCODE) { throw 'Desktop build failed' }
$ui = Get-Content release/ui-files.txt
if ($ui -notmatch '^[a-zA-Z0-9][a-zA-Z0-9._-]*$') { throw 'Unexpected UI manifest path' }
foreach ($file in $ui) {
    Copy-Item -LiteralPath "ui\$file" -Destination "$out\ui"
}
New-Item -ItemType Directory -Force "$out/ui/pdfjs/build","$out/ui/pdfjs/cmaps","$out/ui/pdfjs/standard_fonts" | Out-Null
foreach ($line in Get-Content docs/pdfjs.sha256) {
    $digest,$name = $line.Split(' ')
    $source = "deps/pdfjs/$name"
    if ((Get-FileHash -LiteralPath $source).Hash -ne $digest) { throw "PDF.js checksum mismatch: $name" }
    Copy-Item -LiteralPath $source -Destination "$out/ui/pdfjs/$($name.Replace('.mjs','.js'))"
}
Write-Output 'Ready: dist\SWT\SWT.exe'
if ($SmokeBuild) {
    & $compiler @common @refs /define:PRACTICE /target:winexe /optimize+ /out:build\Practice.exe /win32icon:assets\swt.ico @core src\Desktop.cs src\Bridge.cs
    if ($LASTEXITCODE) { throw 'Isolated practice build failed' }
    & $compiler @common @refs /out:build\Loopback.exe @core src\Bridge.cs tests\Loopback.cs
    if ($LASTEXITCODE) { throw 'Loopback build failed' }
    & $compiler @common @refs /define:UI_TEST /target:winexe /out:dist\SWT\Smoke.exe @core src\Desktop.cs src\Bridge.cs tests\Smoke.cs
    if ($LASTEXITCODE) { throw 'Smoke build failed' }
    & $compiler @common @refs /define:STARTUP_TEST /target:winexe /out:dist\SWT\StartupTest.exe @core src\Desktop.cs src\Bridge.cs tests\StartupTest.cs
    if ($LASTEXITCODE) { throw 'Startup test build failed' }
}
