/**
 * The device id and the player hash (AC-15). The device id is 128 random bits from `crypto.getRandomValues`, written
 * as 32 hexadecimal characters and kept in this browser's local storage; it is never sent. The player hash posted
 * with a first answer is the SHA-256 of the device id, a colon and the level key, so one device's answers to two
 * levels cannot be linked by their hashes, and a hash cannot be turned back into the id.
 *
 * As with the progress (src/lib/store.ts), the page's own copy is used only while storage cannot be: no storage, a
 * read that throws, or a write that was refused. A removed id (site data cleared) makes a new one, and so does
 * `renew`, whenever the device's first answers are thrown away with its progress (R1b.1-3).
 */
import { sha256Hex } from '../core/sha256';

export const DEVICE_KEY = 'line-break:device';
const ID = /^[0-9a-f]{32}$/;

export interface Device {
  /** The device id, made on first use. */
  id(): string;
  /** The hash posted for a level key. */
  hashFor(levelKey: string): string;
  /**
   * Makes a new device id (R1b.1-3, D-61): called whenever this device's first answers are thrown away ("Clear it",
   * "Delete my data", a sign-out), so a later first answer is never posted under a hash the server already counted.
   */
  renew(): string;
}

export const playerHash = (deviceId: string, levelKey: string): string => sha256Hex(`${deviceId}:${levelKey}`);

export function newDeviceId(random: (bytes: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
  return [...random(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function localDevice(storage: () => Storage | null = () => window.localStorage, make: () => string = () => newDeviceId()): Device {
  let memory: string | null = null;
  let writeFailed = false;
  const device: Device = {
    id() {
      let stored: string | null = null;
      let usable = false;
      try {
        const s = storage();
        if (s && !writeFailed) {
          stored = s.getItem(DEVICE_KEY);
          usable = true;
        }
      } catch {
        usable = false;
      }
      if (!usable) return (memory ??= make());
      if (stored && ID.test(stored)) return (memory = stored);
      const fresh = make();
      memory = fresh;
      try {
        storage()?.setItem(DEVICE_KEY, fresh);
      } catch {
        writeFailed = true;
      }
      return fresh;
    },
    hashFor(levelKey) {
      return playerHash(device.id(), levelKey);
    },
    renew() {
      const fresh = make();
      memory = fresh;
      try {
        const s = storage();
        if (s) {
          s.setItem(DEVICE_KEY, fresh);
          writeFailed = false;
        }
      } catch {
        writeFailed = true;
      }
      return fresh;
    },
  };
  return device;
}
