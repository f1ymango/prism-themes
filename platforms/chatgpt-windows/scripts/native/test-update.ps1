# Exercise the real isolated probe with a disposable manifest and no activation or login registration.
. (Join-Path $PSScriptRoot 'common.ps1')
. (Join-Path $PSScriptRoot 'update-package.ps1')
$source=(Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$root=Join-Path $source ('.prism-probe\update-test-'+[guid]::NewGuid().ToString('N'))
$state=Join-Path $root 'state'
New-Item -ItemType Directory -Path $state,(Join-Path $root 'runtime') -Force | Out-Null
Copy-Item -LiteralPath (Get-Command node.exe).Source -Destination (Join-Path $root 'runtime\node.exe')
foreach ($folder in @('scripts\native','native','src','assets')) {
    $dest=Join-Path $root ('app\'+$folder)
    New-Item -ItemType Directory -Path $dest -Force | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $source $folder) | Copy-Item -Destination $dest -Recurse
}
$pkg=Get-PrismRegisteredPackage
# An enabled local Prism installation may already own this build. Validate
# its expected command explicitly without installing or removing any hook.
$expected='fixture'
$local=Join-Path $env:LOCALAPPDATA 'PrismChatGPT'
if (Test-Path -LiteralPath (Join-Path $local 'installation.json')) {
    $registered=Read-PrismInstallation $local
    if ($registered.enabled -and $registered.package -eq $pkg.PackageFullName) {
        $expected='"'+(Join-Path $local 'app\native\ActivationCallback.exe')+'" --config "'+(Join-Path $local 'state\callback.json')+'"'
    }
}
$old=[pscustomobject]@{
    product='prism-chatgpt';schema=1;root=$root;id=[guid]::NewGuid().ToString()
    sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value;autoUpdate=$true;enabled=$true;fixture=$false
    package='OpenAI.Codex_1.0.0.0_x64__2p2nqsd0c76g0';image='';archiveSha256='';executableSha256='';compatibilitySource=''
}
$marker=Join-Path $root 'installation.json'
Write-PrismJson $marker $old
function Assert-Refused($candidate,[string]$reason) {
    try { Update-PrismPackage $root $old $candidate $expected | Out-Null }
    catch { if ($_.Exception.Message -like $reason) { return }; throw }
    throw 'Unexpected automatic approval'
}
Assert-Refused ([pscustomobject]@{PackageFullName=$old.package}) 'App version did not advance*'
Assert-Refused ([pscustomobject]@{PackageFullName='Other_2.0.0.0_x64__other'}) 'Unsupported app identity*'
$old.autoUpdate=$false
Assert-Refused $pkg 'App updated*'
$old.autoUpdate=$true
if ((Read-PrismInstallation $root).package -ne $old.package) { throw 'Rejected update changed manifest' }
$new=Update-PrismPackage $root $old $pkg $expected
if ($new.package -ne $pkg.PackageFullName -or (Read-PrismInstallation $root).package -ne $pkg.PackageFullName) { throw 'Upgrade failed' }
Assert-Refused $pkg 'Automatic check already attempted*'
$attempt=Join-Path $state 'update-attempt.json'
Write-PrismJson $attempt @{package=$pkg.PackageFullName;failure='Synthetic layout failure'}
Assert-Refused $pkg 'Previous automatic check failed: Synthetic layout failure*'
Write-Output 'Passed: identity, same version, opt out, verified upgrade, repeated attempt, original failure retained'
