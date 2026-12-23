// Stands in for the server in the check of the image: tells what it got and answers with two cookies and a header.
import { createServer } from 'node:http';

export const standIn = () =>
  createServer(async (request, response) => {
    let length = 0;
    for await (const part of request) {
      length += part.length;
    }
    response.writeHead(201, {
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
        length,
      }),
    );
  });

if (import.meta.main) {
  standIn().listen(8080);
}
