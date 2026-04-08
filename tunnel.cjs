const lt = require('localtunnel');
const fs = require('fs');

async function start() {
  try {
    const tunnel = await lt({ port: 3001 });
    fs.writeFileSync('tunnel_url.txt', tunnel.url, 'utf8');
    console.log('TUNNEL_READY: ' + tunnel.url);
    
    tunnel.on('close', function() {
      console.log('Tunnel closed, restarting...');
      setTimeout(start, 3000);
    });
    
    tunnel.on('error', function(err) {
      console.log('Tunnel error: ' + err.message);
    });
  } catch(e) {
    console.error('Failed: ' + e.message);
    fs.writeFileSync('tunnel_url.txt', 'ERROR: ' + e.message, 'utf8');
    setTimeout(start, 5000);
  }
}

start();
