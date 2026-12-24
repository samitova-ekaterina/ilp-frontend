// Stands in for the server in the check of the image: tells what it got and answers with two cookies and a header.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

/** A request to this address is refused as after too many tries. */
export const REFUSED = '/api/v1/refused';

export const standIn = () =>
  createServer(async (request, response) => {
    const body = createHash('sha256');
    for await (const part of request) {
      body.update(part);
    }
    response.writeHead(request.url === REFUSED ? 429 : 201, {
      'Content-Type': 'application/json',
      'Retry-After': '58',
      'Set-Cookie': ['SESSION=new; Path=/; HttpOnly; SameSite=Strict', 'XSRF-TOKEN=next; Path=/'],
    });
    response.end(
      JSON.stringify({
        method: request.method,
        url: request.url,
        host: request.headers.host,
        cookie: request.headers.cookie,
        token: request.headers['x-xsrf-token'],
        type: request.headers['content-type'],
        body: body.digest('hex'),
      }),
    );
  });

if (import.meta.main) {
  standIn().listen(Number(process.env.PORT));
}
