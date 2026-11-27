import { Socket } from "node:net";

/**
 * NOTE: stands in for an engine's process that writes what is no answer at all on its channel: a length, and then
 * bytes that are no value. It speaks to the channel by hand, since nothing that serves would say this.
 */
const channel = new Socket({ fd: 3 });
const noise = Buffer.from("this is not a value V8 wrote down");
const length = Buffer.alloc(4);
length.writeUInt32BE(noise.length);
channel.write(Buffer.concat([length, noise]));
