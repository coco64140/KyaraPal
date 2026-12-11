# Prépare la première release de KyaraPal : secrets GitHub, constructions, relais Discord.
# A lancer depuis n'importe où :  & .\scripts\release-setup.ps1
# Chaque étape demande confirmation. Les secrets sont saisis masqués et envoyés directement à GitHub.
$ErrorActionPreference = 'Stop'

$Repo = 'coco64140/KyaraPal'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $gh) { $gh = 'C:\Program Files\GitHub CLI\gh.exe' }
if (-not (Test-Path $gh)) { throw 'GitHub CLI introuvable. Installez-le : winget install GitHub.cli' }
& $gh auth status *> $null
if ($LASTEXITCODE -ne 0) { throw "GitHub CLI n'est pas connecté. Lancez : gh auth login" }

function Confirm-Step([string]$Question) {
  (Read-Host "$Question (o/n)") -match '^[oOyY]'
}

# Saisie masquée par gh lui-même : la valeur ne passe ni par l'historique ni par ce script.
function Set-PromptedSecret([string]$Name) {
  Write-Host "Valeur de $Name :"
  & $gh secret set $Name --repo $Repo
  if ($LASTEXITCODE -ne 0) { throw "Echec de l'enregistrement de $Name." }
}

function Set-FileSecret([string]$Name, [string]$Path) {
  if (-not (Test-Path $Path)) { throw "Fichier introuvable : $Path" }
  & $gh secret set $Name --repo $Repo --body ([Convert]::ToBase64String([IO.File]::ReadAllBytes($Path)))
  if ($LASTEXITCODE -ne 0) { throw "Echec de l'enregistrement de $Name." }
}

function Step-AndroidKey {
  $keystore = Join-Path $env:USERPROFILE 'kyarapal-release.keystore'
  if (Test-Path $keystore) {
    Write-Host "Le keystore existe déjà : $keystore. Etape ignorée."
    return
  }
  if (-not (Get-Command keytool -ErrorAction SilentlyContinue)) {
    throw 'keytool introuvable : installez un JDK (Temurin) ou ajoutez le dossier jbr\bin d''Android Studio au PATH.'
  }
  & (Join-Path $PSScriptRoot 'setup-android-signing.ps1')
}

function Step-WindowsSigning {
  Write-Host 'A = certificat .pfx, B = Azure Trusted Signing, autre touche = annuler.'
  switch ((Read-Host 'Choix').ToUpper()) {
    'A' {
      Set-FileSecret 'WIN_CSC_LINK' (Read-Host 'Chemin du fichier .pfx')
      Set-PromptedSecret 'WIN_CSC_KEY_PASSWORD'
    }
    'B' {
      foreach ($n in 'AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET', 'AZURE_TS_ENDPOINT', 'AZURE_TS_ACCOUNT', 'AZURE_TS_PROFILE', 'AZURE_TS_PUBLISHER') {
        Set-PromptedSecret $n
      }
    }
    default { Write-Host 'Signature Windows ignorée.' }
  }
}

function Step-Builds {
  & $gh workflow run desktop-release.yml --repo $Repo
  & $gh workflow run mobile-release.yml --repo $Repo
  & $gh workflow run ci.yml --repo $Repo -f publish_cws=false
  Write-Host "Constructions lancées. Suivi : https://github.com/$Repo/actions"
  Write-Host "Fichiers à la fin : https://github.com/$Repo/releases"
}

function Step-ChromeStore {
  Write-Host @'
Avant de continuer :
  1. Compte développeur Chrome Web Store créé, et extension envoyée une première fois à la main.
  2. Google Cloud Console : API "Chrome Web Store API" activée, identifiant OAuth "Application Web"
     avec l'URI de redirection http://localhost:3333/oauth2callback.
'@
  if (-not (Confirm-Step 'Tout est prêt ?')) { return }
  Set-PromptedSecret 'CHROME_EXTENSION_ID'
  $id = Read-Host 'Client ID OAuth'
  $secret = Read-Host -AsSecureString 'Client secret OAuth'
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret))
  & $gh secret set CHROME_CLIENT_ID --repo $Repo --body $id
  & $gh secret set CHROME_CLIENT_SECRET --repo $Repo --body $plain
  Write-Host 'Le navigateur va s''ouvrir pour autoriser l''accès. Copiez ensuite le refresh token affiché.'
  node scripts/get-cws-refresh-token.mjs $id $plain
  Set-PromptedSecret 'CHROME_REFRESH_TOKEN'
}

function Step-DiscordRelay {
  Write-Host 'Préparez l''URL du webhook de votre salon #drop (Intégrations, Webhooks, Nouveau webhook).'
  Push-Location (Join-Path $Root 'discord-relay')
  try {
    npx wrangler login
    Write-Host 'Collez l''URL du webhook :'
    npx wrangler secret put DISCORD_WEBHOOK_URL
    if (Confirm-Step 'Protéger le relais par un code membre ?') { npx wrangler secret put COMMUNITY_KEY }
    npx wrangler deploy
    Write-Host 'Donnez à vos membres l''URL affichée ci-dessus, suivie de /drop.'
  } finally { Pop-Location }
}

function Show-ManualTests {
  Write-Host @'
Tests à faire à la main, une fois les constructions terminées :

Installeur Windows (Windows Sandbox) :
  1. Installer Kyara Manager, connecter un compte de test, fermer Kyara Manager.
  2. Installer KyaraPal avec le .exe de la release.
  3. Vérifier que le compte apparaît, déjà connecté, avec ses réglages.

Moteur partagé Android :
  1. Installer l'APK, connecter un compte.
  2. Réglages : activer "Moteur partagé en arrière-plan (expérimental)".
  3. Fermer l'app quelques heures, puis vérifier le journal (cycles, ventes, erreurs).
'@
}

$steps = [ordered]@{
  '1' = @('Clé de signature Android', ${function:Step-AndroidKey})
  '2' = @('Signature de l''installeur Windows (facultatif, payant)', ${function:Step-WindowsSigning})
  '3' = @('Lancer les constructions (desktop, Android, extension)', ${function:Step-Builds})
  '4' = @('Publication automatique sur le Chrome Web Store (facultatif)', ${function:Step-ChromeStore})
  '5' = @('Relais Discord #drop (facultatif)', ${function:Step-DiscordRelay})
  '6' = @('Rappel des tests manuels', ${function:Show-ManualTests})
}

while ($true) {
  Write-Host "`nKyaraPal : préparation de la release ($Repo)"
  foreach ($k in $steps.Keys) { Write-Host "  $k. $($steps[$k][0])" }
  Write-Host '  Q. Quitter'
  $choice = (Read-Host 'Etape').Trim().ToUpper()
  if ($choice -eq 'Q') { break }
  if (-not $steps.Contains($choice)) { continue }
  try { & $steps[$choice][1] } catch { Write-Host "Erreur : $($_.Exception.Message)" -ForegroundColor Red }
}
