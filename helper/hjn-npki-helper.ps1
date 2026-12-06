# 행정누리 전자민원 - 공동인증서 도우미 (Windows)
#
# 하는 일: 이 PC 의 공동인증서 저장 위치(NPKI)에서 인증서를 찾아, 전자민원 화면이 목록으로 보여 줄 수 있게 넘깁니다.
#  - 이 PC 안(127.0.0.1)에서만 열립니다. 다른 기기에서는 접속할 수 없습니다.
#  - 아래 $AllowedOrigins 의 전자민원 사이트가 보낸 요청에만 답합니다 (다른 사이트는 거절).
#  - 인증서 목록을 넘길 때마다 '허용할까요?' 창으로 물어봅니다.
#  - 개인키 파일(signPri.key)은 인증서 비밀번호로 잠긴 그대로 넘깁니다. 비밀번호는 이 도우미가 받지도 묻지도 않습니다.
#  - 찾는 곳: %USERPROFILE%\AppData\LocalLow\NPKI, 각 드라이브(이동식 디스크 포함)의 \NPKI
#
# 켜기: hjn-npki-helper.bat 더블클릭 (검은 창이 떠 있는 동안 동작, 끄려면 창 닫기)

param(
    [int]$Port = 47321,
    # 시험용: 묻는 창 없이 답함
    [switch]$NoPrompt
)

$AllowedOrigins = @('__ALLOWED_ORIGIN__')
$Version = '1'
$ErrorActionPreference = 'Stop'

if (-not $NoPrompt) { Add-Type -AssemblyName System.Windows.Forms }

function Find-NpkiCerts {
    $roots = New-Object System.Collections.Generic.List[string]
    $roots.Add((Join-Path $env:USERPROFILE 'AppData\LocalLow\NPKI'))
    foreach ($d in [System.IO.DriveInfo]::GetDrives()) {
        try {
            if ($d.IsReady -and ($d.DriveType -eq 'Fixed' -or $d.DriveType -eq 'Removable')) {
                $roots.Add((Join-Path $d.RootDirectory.FullName 'NPKI'))
            }
        } catch { }
    }
    $seen = @{}
    $out = New-Object System.Collections.Generic.List[object]
    foreach ($root in $roots) {
        if (-not (Test-Path -LiteralPath $root -PathType Container)) { continue }
        # NPKI\<인증기관>\USER\<사용자>\signCert.der 구조. 너무 깊이 들어가지 않는다
        $certs = Get-ChildItem -LiteralPath $root -Recurse -Filter 'signCert.der' -File -ErrorAction SilentlyContinue |
            Where-Object { ($_.FullName.Substring($root.Length) -split '\\').Count -le 6 }
        foreach ($c in $certs) {
            $keyPath = Join-Path $c.DirectoryName 'signPri.key'
            if (-not (Test-Path -LiteralPath $keyPath -PathType Leaf)) { continue }
            $k = Get-Item -LiteralPath $keyPath
            if ($c.Length -gt 20000 -or $k.Length -gt 20000) { continue }
            $certBytes = [System.IO.File]::ReadAllBytes($c.FullName)
            $id = [Convert]::ToBase64String($certBytes)
            if ($seen.ContainsKey($id)) { continue }
            $seen[$id] = $true
            $out.Add([ordered]@{
                cert  = $id
                key   = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($keyPath))
                where = $root
            })
        }
    }
    return ,$out
}

function Send-Response($stream, [int]$status, [string]$reason, [hashtable]$headers, [string]$body) {
    $bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($body)
    $sb = New-Object System.Text.StringBuilder
    [void]$sb.Append("HTTP/1.1 $status $reason`r`n")
    foreach ($h in $headers.Keys) { [void]$sb.Append("${h}: $($headers[$h])`r`n") }
    [void]$sb.Append("Content-Length: $($bodyBytes.Length)`r`n")
    [void]$sb.Append("Cache-Control: no-store`r`nConnection: close`r`n`r`n")
    $head = [System.Text.Encoding]::ASCII.GetBytes($sb.ToString())
    $stream.Write($head, 0, $head.Length)
    if ($bodyBytes.Length -gt 0) { $stream.Write($bodyBytes, 0, $bodyBytes.Length) }
    $stream.Flush()
}

function Json($obj) { return (ConvertTo-Json -InputObject $obj -Compress -Depth 4) }

function Ask-User([int]$count) {
    if ($NoPrompt) { return $true }
    $msg = "전자민원($($AllowedOrigins -join ', '))이 이 PC 의 공동인증서 목록 $count 개를 읽으려 합니다.`r`n`r`n" +
        "지금 전자민원 화면에서 '인증서 불러오기'를 누르셨다면 '예'를 누르세요.`r`n" +
        "(개인키는 인증서 비밀번호로 잠긴 그대로 넘어가며, 비밀번호는 넘어가지 않습니다)"
    $r = [System.Windows.Forms.MessageBox]::Show($msg, '공동인증서 도우미', 'YesNo', 'Question', 'Button2',
        [System.Windows.Forms.MessageBoxOptions]::DefaultDesktopOnly)
    return ($r -eq [System.Windows.Forms.DialogResult]::Yes)
}

function Handle-Client($client) {
    $client.ReceiveTimeout = 5000
    $stream = $client.GetStream()
    $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 4096, $true)
    $first = $reader.ReadLine()
    if (-not $first) { return }
    $parts = $first -split ' '
    if ($parts.Count -lt 2) { return }
    $method = $parts[0]
    $path = $parts[1]
    $hdr = @{}
    $n = 0
    while ($true) {
        $line = $reader.ReadLine()
        if ($line -eq $null -or $line -eq '') { break }
        if (++$n -gt 100) { return }
        $i = $line.IndexOf(':')
        if ($i -gt 0) { $hdr[$line.Substring(0, $i).Trim().ToLowerInvariant()] = $line.Substring($i + 1).Trim() }
    }
    $origin = [string]$hdr['origin']
    $host_ = [string]$hdr['host']

    # 이 PC 주소로 온 요청만 (다른 이름으로 우회하는 공격 막기), 허용한 전자민원 사이트만
    if ($host_ -ne "127.0.0.1:$Port" -and $host_ -ne "localhost:$Port") {
        Send-Response $stream 421 'Misdirected Request' @{ 'Content-Type' = 'text/plain' } 'bad host'
        return
    }
    if (-not ($AllowedOrigins -contains $origin)) {
        Send-Response $stream 403 'Forbidden' @{ 'Content-Type' = 'text/plain' } 'origin not allowed'
        Write-Host ("[거절] 허용하지 않은 사이트의 요청: " + $origin)
        return
    }
    $cors = @{
        'Access-Control-Allow-Origin'  = $origin
        'Vary'                         = 'Origin'
        'Content-Type'                 = 'application/json; charset=utf-8'
        'X-Content-Type-Options'       = 'nosniff'
    }
    if ($method -eq 'OPTIONS') {
        $cors['Access-Control-Allow-Methods'] = 'GET'
        $cors['Access-Control-Allow-Private-Network'] = 'true'
        $cors['Access-Control-Max-Age'] = '600'
        Send-Response $stream 204 'No Content' $cors ''
        return
    }
    if ($method -ne 'GET') {
        Send-Response $stream 405 'Method Not Allowed' $cors (Json @{ ok = $false; message = 'GET 만 됩니다.' })
        return
    }
    $cors['Access-Control-Allow-Private-Network'] = 'true'
    switch ($path) {
        '/hjn-npki/v1/ping' {
            Send-Response $stream 200 'OK' $cors (Json ([ordered]@{ ok = $true; version = $Version }))
        }
        '/hjn-npki/v1/certs' {
            $items = Find-NpkiCerts
            if (-not (Ask-User $items.Count)) {
                Write-Host '[거절] 사용자가 허용하지 않았습니다.'
                Send-Response $stream 403 'Forbidden' $cors (Json @{ ok = $false; message = '인증서 도우미에서 허용하지 않았습니다.' })
                return
            }
            Write-Host ("[허용] 인증서 " + $items.Count + "개를 넘겼습니다.")
            Send-Response $stream 200 'OK' $cors (Json ([ordered]@{ ok = $true; items = @($items) }))
        }
        default {
            Send-Response $stream 404 'Not Found' $cors (Json @{ ok = $false; message = '없는 주소' })
        }
    }
}

$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
try {
    $listener.Start()
} catch {
    Write-Host "포트 $Port 를 열 수 없습니다. 도우미가 이미 켜져 있는지 확인하세요." -ForegroundColor Red
    exit 1
}
Write-Host '공동인증서 도우미가 켜졌습니다.' -ForegroundColor Green
Write-Host ("허용한 사이트: " + ($AllowedOrigins -join ', '))
Write-Host '전자민원 화면에서 [인증서 불러오기]를 누르세요. 끄려면 이 창을 닫으세요.'
while ($true) {
    $client = $listener.AcceptTcpClient()
    try { Handle-Client $client } catch { Write-Host ("오류: " + $_) -ForegroundColor Yellow } finally { $client.Close() }
}
