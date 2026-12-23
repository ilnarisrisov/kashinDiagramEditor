param([switch]$Smoke, [switch]$Files)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$version = (Get-Content ../apps/web/package.json -Raw | ConvertFrom-Json).version
$src = "dist/test-$version"
if (!(Get-Content dist/Release.cs -Raw).StartsWith('#define TEST_BUILD')) { throw 'Run build.ps1 -TestBuild first' }
$dir = 'dist\demo-' + [guid]::NewGuid().ToString('N').Substring(0,8)
New-Item -ItemType Directory "$dir/editor","$dir/fixture" | Out-Null
Copy-Item "$src/*.dll","$src/LICENSE.txt" $dir
Copy-Item "$src/index.html","$src/editor.css" "$dir/editor"
if ($Files) {
    Copy-Item "$src/Kashin.exe" $dir
    Copy-Item "$src/editor.js" "$dir/editor"
    Resolve-Path "$dir\Kashin.exe"
    if ($Smoke) {
        & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /platform:x64 /codepage:65001 "/out:$dir\FileSmoke.exe" FileSmoke.cs
        if ($LASTEXITCODE) { throw 'File smoke build failed' }
        Set-Location $dir
        & .\FileSmoke.exe
        if ($LASTEXITCODE) { throw 'File smoke failed' }
    }
    return
}
Copy-Item "$src/Kashin.exe","$src/editor.js","$src/Kashin-update.txt" "$dir/fixture"
$old = '0.4.99'
(Get-Content "$src/editor.js" -Raw -Encoding UTF8).Replace('"'+$version+'"','"'+$old+'"') | Set-Content "$dir/editor/editor.js" -Encoding UTF8
(Get-Content dist/Release.cs -Raw).Replace($version,$old).Replace('DemoVersion = "'+$old+'"','DemoVersion = "'+$version+'"') | Set-Content dist\Previous.cs -Encoding ascii
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$refs = '/reference:Microsoft.Web.WebView2.Core.dll,Microsoft.Web.WebView2.WinForms.dll,System.Net.Http.dll,System.Security.dll'
& $csc /nologo /target:winexe /define:TEST_BUILD /platform:x64 /codepage:65001 "/out:$dir\Kashin.exe" "/lib:$dir" $refs Editor.cs Update.cs dist\Previous.cs
if ($LASTEXITCODE) { throw 'Demo build failed' }
Resolve-Path "$dir\Kashin.exe"
if ($Smoke) {
    & $csc /nologo /platform:x64 /codepage:65001 "/out:$dir\Smoke.exe" "/lib:$dir" $refs Smoke.cs
    if ($LASTEXITCODE) { throw 'Smoke build failed' }
    Set-Location $dir
    $env:KASHIN_SMOKE = '1'
    & ./Smoke.exe
    if ($LASTEXITCODE) { throw 'Smoke failed' }
    for ($i=0; $i -lt 100 -and !(Test-Path result.txt); $i++) { Start-Sleep -Milliseconds 100 }
    $result = Get-Content result.txt -Raw -Encoding UTF8
    $result
    if (!$result.Contains($version) -or !$result.Contains('Элемент 1')) { throw 'Restore failed' }
}
