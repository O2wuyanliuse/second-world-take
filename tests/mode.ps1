$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot '../release/verify-mode.ps1')
$base=[Text.Encoding]::Unicode.GetBytes('首用试用数据 .swt-managed-rc 离线模拟助手')
$live=[Text.Encoding]::Unicode.GetBytes('SecondWorldTake-v0.3-Preview')
foreach($pad in 0,1) {
    $bytes=[byte[]]::new($pad)+$base
    if(!(Test-SwtOfflineProgram $bytes)){throw 'Valid marker alignment refused'}
    if(Test-SwtOfflineProgram ($bytes+[byte]0+$live)){throw 'Preview path accepted'}
}
if(Test-SwtOfflineProgram $live){throw 'Normal binary accepted'}
$prod=[Text.Encoding]::Unicode.GetBytes('Second World Take managed 1 作品数据 Second World Take 1.0.0')
foreach($pad in 0,1){
    $bytes=[byte[]]::new($pad)+$prod
    if(!(Test-SwtProductionProgram $bytes)){throw 'Stable program refused'}
    if((Test-SwtProductionProgram ($bytes+$base)) -or (Test-SwtProductionProgram ($bytes+$live))){throw 'Mixed production build accepted'}
}
Write-Output 'PASS both marker offsets, mixed and live rejected'
