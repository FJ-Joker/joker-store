// Cloudflare Workers entry: runs the Express app through the Node http bridge.
import { httpServerHandler } from 'cloudflare:node';
import app from '../server.js';

app.listen(8080);
export default httpServerHandler({ port: 8080 });
