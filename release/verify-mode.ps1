# Managed metadata strings are length-prefixed, with no guarantee of even byte alignment.
function Test-SwtOfflineProgram([byte[]]$Bytes) {
    if($Bytes.Length -lt 2){return $false}
    $strings = [Text.Encoding]::Unicode.GetString($Bytes) + [char]0 +
        [Text.Encoding]::Unicode.GetString($Bytes,1,$Bytes.Length-1)
    return $strings.Contains('首用试用数据') -and $strings.Contains('.swt-managed-rc') -and
        $strings.Contains('离线模拟助手') -and !$strings.Contains('SecondWorldTake-v0.3-Preview')
}

function Test-SwtProductionProgram([byte[]]$Bytes) {
    if($Bytes.Length -lt 2){return $false}
    $s=[Text.Encoding]::Unicode.GetString($Bytes) + [char]0 + [Text.Encoding]::Unicode.GetString($Bytes,1,$Bytes.Length-1)
    return $s.Contains('Second World Take managed 1') -and $s.Contains('作品数据') -and
        $s.Contains('Second World Take 1.0.0') -and !$s.Contains('首用试用数据') -and
        !$s.Contains('SecondWorldTake-v0.3-Preview') -and !$s.Contains('.swt-managed-rc')
}
