param([switch]$Browser,[switch]$FirstUseTrial,[switch]$Production)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
& .\build.ps1 -SmokeBuild:$Browser -FirstUseTrial:$FirstUseTrial -Production:$Production
$maximum = 0
foreach ($file in (Get-ChildItem src,tests,release -Filter '*.cs')) {
    $tree = [Microsoft.CodeAnalysis.CSharp.CSharpSyntaxTree]::ParseText([IO.File]::ReadAllText($file.FullName))
    foreach ($item in $tree.GetRoot().DescendantNodes()) {
        if ($item -is [Microsoft.CodeAnalysis.CSharp.Syntax.BaseMethodDeclarationSyntax] -or
            $item -is [Microsoft.CodeAnalysis.CSharp.Syntax.AnonymousFunctionExpressionSyntax]) {
            $span = $item.GetLocation().GetLineSpan()
            $length = 1 + $span.EndLinePosition.Line - $span.StartLinePosition.Line
            $maximum = [Math]::Max($maximum,$length)
            if ($length -gt 80) { throw "Function over 80 lines in $file" }
        }
    }
}
Write-Output "C# AST maximum $maximum lines"
foreach ($file in (Get-ChildItem ui,tests -File | Where-Object { $_.Extension -in '.js','.mjs' })) {
    & node --check $file.FullName
    if ($LASTEXITCODE) { throw "Syntax error in $file" }
    $content = Get-Content -LiteralPath $file.FullName -Encoding utf8
    $start = -1
    for ($i=0; $i -lt $content.Count; $i++) {
        if ($content[$i] -match '^(export )?(async )?function ') { $start=$i }
        if ($start -ge 0 -and $content[$i] -match '^}') {
            if ($i-$start+1 -gt 80) { throw "Long function in $file at line $start" }
            $start = -1
        }
    }
}
& node --expose-internals tests/size.mjs
if ($LASTEXITCODE) { throw 'JavaScript AST size check failed' }
function Invoke-SwtNodeTest([string]$Name, [string[]]$Options = @()) {
    & node @Options "tests/$Name.mjs"
    if ($LASTEXITCODE) { throw "$Name regression failed" }
}
foreach ($name in 'repository','preferences','outline','prose','crossCheck','graphPlan','historyFeedback','canvasGeometry','bridge','relocation',
         'similarity','replyProtocol','roundtrip','rejection','removalRules','discussion','contextPack','scopeRules') {
    Invoke-SwtNodeTest $name
}
& ./tests/mode.ps1
& node tests/branding.mjs dist/SWT/SWT.exe
if ($LASTEXITCODE) { throw 'Application icon verification failed' }
& node tests/eraRules.mjs
if ($LASTEXITCODE) { throw 'Era rules failed' }
& node --max-old-space-size=512 tests/frames.mjs
if ($LASTEXITCODE) { throw 'Seed frame and scale rules failed' }
& node tests/roadRules.mjs
if ($LASTEXITCODE) { throw 'Road coverage failed' }
& node tests/timeModel.mjs
if ($LASTEXITCODE) { throw 'Timeline projection failed' }
& node --max-old-space-size=512 tests/seed.mjs --pure
if ($LASTEXITCODE) { throw 'Seed reproducibility failed' }
if ($Browser) {
    $modes = & ./tests/browserSuites.ps1
    foreach ($mode in $modes) {
        Write-Output "Browser suite $mode"
        & node tests/browser.mjs "--$mode"
        if ($LASTEXITCODE) { throw "Browser regression failed: $mode" }
    }
    Invoke-SwtNodeTest 'browser'
}
if (Test-Path -LiteralPath .git) {
    & git -C $PSScriptRoot diff --check HEAD
    if ($LASTEXITCODE) { throw 'Whitespace check failed' }
} else {
    Write-Output 'No Git metadata in source export. Check whitespace against HEAD in the working repository.'
}
Write-Output 'Local checks finished.'
