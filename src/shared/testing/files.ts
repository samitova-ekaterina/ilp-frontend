import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';

// A browser has one family of these classes, and the tests had two: the files of jsdom and the requests of Node. Since
// Node 24 a request with a form breaks off at a file of jsdom, so here all of them are of Node.
export async function takeTheFilesOfNode(): Promise<void> {
  const headers = { 'content-type': 'application/x-www-form-urlencoded' };
  const { constructor: NodeForm } = await new Response('', { headers }).formData();
  Object.assign(globalThis, {
    Blob: NodeBlob,
    File: NodeFile,
    FormData: NodeForm,
    // Vitest stands before the class of Node to turn the files of jsdom into others.
    Request: Object.getPrototypeOf(Request),
  });
}
