import { Client, Server } from 'node-osc';

// --- SENDING ---
// Send an OSC message to pi on port 12345
const client = new Client('XXX.XXX.XXX.XX', 12345);

async function sendMessages(){
  const calls = [
    ['/all/lift/off']
  ]
  
  for(const call of calls){
    await client.send(...call);
    await console.log('Sent %s', call)
  }
  client.close();
  console.log('All messages sent');
}

sendMessages();
