/**
 * The Yjs part of the live connection: binary frames that start with a message type, as in
 * y-websocket. 0: document sync (y-protocols/sync), 1: cursors (y-protocols/awareness).
 */
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import type { Awareness } from 'y-protocols/awareness';
import { applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import { readSyncMessage, writeSyncStep1, writeUpdate } from 'y-protocols/sync';
import type * as Y from 'yjs';

export const MESSAGE_SYNC = 0;
export const MESSAGE_AWARENESS = 1;

/** The first sync message: the server's state, so the browser can send what the server lacks. */
export function syncStep1Message(doc: Y.Doc): Uint8Array {
  const encoder = new encoding.Encoder();
  encoding.writeVarUint(encoder, MESSAGE_SYNC);
  writeSyncStep1(encoder, doc);
  return encoding.toUint8Array(encoder);
}

/** A document change to pass on. */
export function updateMessage(update: Uint8Array): Uint8Array {
  const encoder = new encoding.Encoder();
  encoding.writeVarUint(encoder, MESSAGE_SYNC);
  writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

/** The cursors of the given clients (all known ones by default). */
export function awarenessMessage(awareness: Awareness, clients?: number[]): Uint8Array {
  const encoder = new encoding.Encoder();
  encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
  encoding.writeVarUint8Array(
    encoder,
    encodeAwarenessUpdate(awareness, clients ?? [...awareness.getStates().keys()]),
  );
  return encoding.toUint8Array(encoder);
}

/**
 * Applies one binary message from a browser, with `origin` as the transaction origin (so edits
 * are attributed to the connection's participant). Returns the reply to send back, if any.
 * Throws on a message that cannot be read.
 */
export function readMessage(
  data: Uint8Array,
  doc: Y.Doc,
  awareness: Awareness,
  origin: unknown,
): Uint8Array | null {
  const decoder = new decoding.Decoder(data);
  const type = decoding.readVarUint(decoder);
  if (type === MESSAGE_SYNC) {
    const encoder = new encoding.Encoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    readSyncMessage(decoder, encoder, doc, origin);
    // Only sync step 1 needs an answer; the encoder then holds more than the message type.
    return encoding.length(encoder) > 1 ? encoding.toUint8Array(encoder) : null;
  }
  if (type === MESSAGE_AWARENESS) {
    applyAwarenessUpdate(awareness, decoding.readVarUint8Array(decoder), origin);
    return null;
  }
  throw new Error(`Unknown live message type ${String(type)}.`);
}
