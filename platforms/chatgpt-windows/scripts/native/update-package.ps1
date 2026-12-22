# Called only at worker startup, before registering a package session.
function Get-PrismRegisteredPackage {
    Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1
}

function Get-PrismVersion([string]$Name) {
    if ($Name -notmatch '^OpenAI\.Codex_(\d+\.\d+\.\d+\.\d+)_x64__2p2nqsd0c76g0$') { throw 'Unsupported app identity' }
    return [version]$Matches[1]
}

function Update-PrismPackage($Root, $Previous, $Package, $Command) {
    if ($Previous.autoUpdate -ne $true -or $Previous.fixture -or !$Previous.enabled) { throw 'App updated. Run /prism repair to check the new build' }
    $name=$Package.PackageFullName
    if ((Get-PrismVersion $name) -le (Get-PrismVersion $Previous.package)) { throw 'App version did not advance. Run /prism repair' }
    $startedAttempt=$false
    $guard=Enter-PrismMaintenance $Root 0
    try {
        $state=Join-Path $Root 'state'
        $attempt=Join-Path $state 'update-attempt.json'
        $stop=Join-Path $state 'stop'
        $source=Join-Path $Root 'app'
        $node=Join-Path $Root 'runtime\node.exe'
        $image=Join-Path $Package.InstallLocation 'app\ChatGPT.exe'
        $archive=Join-Path $Package.InstallLocation 'app\resources\app.asar'
        Start-Sleep -Seconds 2
        if ((Get-PrismRegisteredPackage).PackageFullName -ne $name -or (Test-Path -LiteralPath $stop)) { throw 'Package registration changed during preparation' }
        [void](Test-PrismHookOwnership $name $Command)
        $exeHash=Get-PrismFileHash $image
        $archiveHash=Get-PrismFileHash $archive
        if (Test-Path -LiteralPath $attempt) {
            $prior=Read-PrismJson $attempt
            if ($prior.package -eq $name) {
                if ($prior.failure) { throw ('Previous automatic check failed: '+$prior.failure+' Run /prism repair') }
                throw 'Automatic check already attempted for this build. Run /prism repair'
            }
        }
        $record=@{package=$name;at=[DateTime]::UtcNow.ToString('o')}
        Write-PrismJson $attempt $record
        $startedAttempt=$true
        $candidate=& (Join-Path $PSScriptRoot 'approve-build.ps1') -InstallRoot $Root -SourceRoot $source -ForceCheck
        if (!$candidate.approval -or $candidate.package -ne $name -or $candidate.image -ne $image -or
            $candidate.executableSha256 -ne $exeHash -or $candidate.archiveSha256 -ne $archiveHash) { throw 'App changed during isolated review' }
        $cache=Join-Path $state 'builds.json'
        $cacheScript=Join-Path $source 'scripts\native\build-cache.mjs'
        & $node $cacheScript --cache $cache --approval $candidate.approvalPath
        if ($LASTEXITCODE -ne 0) { throw 'Invalid build proof' }
        $confirmed=Get-PrismRegisteredPackage
        $current=Read-PrismInstallation $Root
        if (!$current.enabled -or !$current.autoUpdate -or $current.id -ne $Previous.id -or $current.package -ne $Previous.package -or
            $confirmed.PackageFullName -ne $name -or $confirmed.InstallLocation -ne $Package.InstallLocation -or
            (Get-PrismFileHash $image) -ne $exeHash -or (Get-PrismFileHash $archive) -ne $archiveHash -or
            (Test-Path -LiteralPath $stop)) { throw 'Installation changed while checking the update' }
        [void](Test-PrismHookOwnership $name $Command)
        foreach ($key in @('package','image','executableSha256','archiveSha256','compatibilitySource')) { $current.$key=$candidate.$key }
        Write-PrismJson (Join-Path $Root 'installation.json') $current
        return $current
    } catch {
        if ($startedAttempt) {
            $record.failure=$_.Exception.Message
            Write-PrismJson $attempt $record
        }
        throw
    } finally { $guard.ReleaseMutex(); $guard.Dispose() }
}
