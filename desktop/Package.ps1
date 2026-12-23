# Windows user key container. Never write the private key into the repository.
param([string]$Version, [switch]$Publish, [switch]$TestBuild)
$ErrorActionPreference = 'Stop'
$container = New-Object Security.Cryptography.CspParameters(24)
$container.KeyContainerName = if ($TestBuild) { 'Kashin.Update.Tests' } else { 'Kashin.Update.Releases.v1' }
$container.Flags = [Security.Cryptography.CspProviderFlags]::UseNonExportableKey
$key = New-Object Security.Cryptography.RSACryptoServiceProvider(3072, $container)
$publicKey = $key.ToXmlString($false)
$pin = if ($TestBuild) { 'dist/test-public.xml' } else { 'update-public.xml' }
if (!(Test-Path $pin)) {
    Set-Content $pin $publicKey -Encoding ascii
}
if ((Get-Content $pin -Raw).Trim() -ne $publicKey) {
    throw 'Signing key mismatch. Use the original release account or build with -TestBuild.'
}

if (!$Publish) {
    $symbol = if ($TestBuild) { '#define TEST_BUILD' } else { '' }
    Set-Content dist/Release.cs "$symbol
[assembly: System.Reflection.AssemblyVersion(""$Version"")]
internal static class Release {
    internal const string DemoVersion = ""$Version"";
    internal const string Version = ""$Version"";
    internal const string Key = ""$publicKey"";
}" -Encoding ascii
    return
}

$out = if ($TestBuild) { "dist/test-$Version" } else { "dist/release-$Version" }
New-Item $out -ItemType Directory -Force | Out-Null
$inputs = @('dist/Kashin.exe', 'dist/webview/lib/net462/Microsoft.Web.WebView2.Core.dll',
    'dist/webview/lib/net462/Microsoft.Web.WebView2.WinForms.dll',
    'dist/webview/build/native/x64/WebView2Loader.dll', 'dist/webview/LICENSE.txt',
    '../apps/web/dist/desktop/index.html', '../apps/web/dist/desktop/editor.js',
    '../apps/web/dist/desktop/editor.css')
$manifest = @($Version)
foreach ($file in $inputs) {
    $info = Get-Item $file
    Copy-Item $info.FullName $out -Force
    $digest = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($info.FullName))).Replace('-', '')
    $manifest += "$($info.Name) $($info.Length) $digest"
}
$bytes = [Text.Encoding]::ASCII.GetBytes(($manifest -join [char]10))
$sig = [Convert]::ToBase64String($key.SignData($bytes, 'SHA256'))
Set-Content "$out/Kashin-update.txt" ($sig + [char]10 + [Text.Encoding]::ASCII.GetString($bytes)) -NoNewline -Encoding ascii
if (!$TestBuild) { Copy-Item dist/Kashin-x64.msi $out -Force }
