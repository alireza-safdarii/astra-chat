const { spawn } = require('child_process');
const http = require('http');

let logs = [];
let testDone = false;

const testHtml = `
<!DOCTYPE html>
<html>
<head><title>WebRTC Test</title></head>
<body>
<h1>WebRTC Test</h1>
<div id="log"></div>
<script>
async function sendLog(msg) {
  try {
    await fetch('/log', { method: 'POST', body: msg });
  } catch (e) {}
}

async function runTest() {
  await sendLog('Starting WebRTC DataChannel test...');
  
  const config = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    ]
  };

  const pc1 = new RTCPeerConnection(config);
  const pc2 = new RTCPeerConnection(config);

  pc1.onicecandidate = async (e) => {
    if (e.candidate) {
      await sendLog('[PC1] Candidate: ' + e.candidate.type);
      try {
        await pc2.addIceCandidate(e.candidate);
      } catch (err) {
        await sendLog('[PC2] Error adding candidate: ' + err.message);
      }
    }
  };

  pc2.onicecandidate = async (e) => {
    if (e.candidate) {
      await sendLog('[PC2] Candidate: ' + e.candidate.type);
      try {
        await pc1.addIceCandidate(e.candidate);
      } catch (err) {
        await sendLog('[PC1] Error adding candidate: ' + err.message);
      }
    }
  };

  pc2.ondatachannel = (e) => {
    sendLog('[PC2] ondatachannel event fired!');
    const dc = e.channel;
    dc.onopen = () => {
      sendLog('SUCCESS: PC2 DataChannel opened!');
      dc.send('Hello from PC2');
    };
    dc.onmessage = (ev) => {
      sendLog('[PC2] Message received: ' + ev.data);
    };
  };

  const dc1 = pc1.createDataChannel('test-dc');
  dc1.onopen = () => {
    sendLog('SUCCESS: PC1 DataChannel opened!');
    dc1.send('Hello from PC1');
  };
  dc1.onmessage = (ev) => {
    sendLog('[PC1] Message received: ' + ev.data);
    sendLog('ALL_TESTS_FINISHED_SUCCESS');
  };

  const offer = await pc1.createOffer();
  await pc1.setLocalDescription(offer);
  await pc2.setRemoteDescription(offer);

  const answer = await pc2.createAnswer();
  await pc2.setLocalDescription(answer);
  await pc1.setRemoteDescription(answer);

  await sendLog('SDP exchanged successfully.');
}

runTest().catch(async (err) => {
  await sendLog('ERROR: ' + err.stack || err.message);
});
</script>
</body>
</html>
`;

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/log') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      console.log('BROWSER_LOG:', body);
      logs.push(body);
      if (body.includes('ALL_TESTS_FINISHED_SUCCESS')) {
        testDone = true;
      }
      res.end('OK');
    });
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(testHtml);
});

server.listen(9988, () => {
  console.log('Test server listening on port 9988');

  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const edge = spawn(edgePath, [
    '--headless',
    '--disable-gpu',
    'http://127.0.0.1:9988'
  ]);

  const checkInterval = setInterval(() => {
    if (testDone) {
      console.log('Test completed successfully!');
      clearInterval(checkInterval);
      edge.kill();
      server.close();
      process.exit(0);
    }
  }, 200);

  setTimeout(() => {
    console.log('Timeout. Logs received:');
    console.log(logs.join('\n'));
    clearInterval(checkInterval);
    edge.kill();
    server.close();
    process.exit(testDone ? 0 : 1);
  }, 6000);
});
