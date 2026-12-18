param([Parameter(ValueFromRemainingArguments=$true)][string[]]$LauncherArgs)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
& node scripts/launch.js @LauncherArgs
exit $LASTEXITCODE
