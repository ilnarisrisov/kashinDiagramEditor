param([switch]$TestBuild)
$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot\.."
npm.cmd run build --workspace @kashin/web -- --mode desktop
if ($LASTEXITCODE) { throw 'Frontend build failed' }
$version = (Get-Content apps/web/package.json -Raw | ConvertFrom-Json).version
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force dist, ../apps/web/public/downloads | Out-Null

function Expand-BuildPackage($name, $package, $release, $hash) {
    $archive = "dist/$name.zip"
    if (!(Test-Path $archive)) {
        $url = "https://api.nuget.org/v3-flatcontainer/$package/$release/$package.$release.nupkg"
        Invoke-WebRequest -UseBasicParsing $url -OutFile "$archive.tmp"
        Move-Item "$archive.tmp" $archive
    }
    if ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes((Resolve-Path $archive)))).Replace("-", "") -ne $hash) { throw "Invalid checksum: $archive" }
    New-Item -ItemType Directory -Force "dist/$name" | Out-Null
    tar.exe -xf $archive -C "dist/$name"
    if ($LASTEXITCODE) { throw "Cannot extract $archive" }
}

Expand-BuildPackage webview microsoft.web.webview2 1.0.4402.50 CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B
Expand-BuildPackage wix wix 3.14.1 15D50463C73DCE31FBEA5440AC33AF47E92D54D4188166D207E9E39577B8FE0F

& ./Package.ps1 -Version $version -TestBuild:$TestBuild
$defines = if ($TestBuild) { "/define:TEST_BUILD" } else { "/define:PRODUCTION" }
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo $defines /target:winexe /platform:x64 /codepage:65001 /out:dist\Kashin.exe `
    /lib:dist\webview\lib\net462 /reference:Microsoft.Web.WebView2.Core.dll,Microsoft.Web.WebView2.WinForms.dll,System.Net.Http.dll,System.Security.dll Editor.cs Update.cs dist\Release.cs
if ($LASTEXITCODE) { throw 'Compilation failed' }
if ($TestBuild) {
    & ./Package.ps1 -Version $version -Publish -TestBuild
    return
}
& .\dist\wix\tools\candle.exe -nologo -arch x64 "-dVersion=$version" -out dist\Installer.wixobj Installer.wxs
if ($LASTEXITCODE) { throw 'WiX compilation failed' }
& .\dist\wix\tools\light.exe -nologo -ext WixUIExtension -cultures:ru-ru -spdb -out dist\Kashin-x64.msi dist\Installer.wixobj
if ($LASTEXITCODE) { throw 'MSI build failed' }
& ./Package.ps1 -Version $version -Publish -TestBuild:$TestBuild
if (!$TestBuild) { Copy-Item dist\Kashin-x64.msi ../apps/web/public/downloads/ -Force }
