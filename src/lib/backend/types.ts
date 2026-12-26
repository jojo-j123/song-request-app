import type {
  ActionResult,
  AdminAction,
  ConnectionStatus,
  CreateEventInput,
  EventInfo,
  EventSnapshot,
  SubmitInput,
} from '../types';

export interface Backend {
  mode: 'local' | 'supabase';

  // Access: every event has a PIN. No accounts, no email.
  /** Check the PIN and remember on this device that it may run the event. Returns the event's real code. */
  unlockEvent(eventId: string, pin: string): Promise<ActionResult<{ eventId: string }>>;
  canAdmin(eventId: string): Promise<boolean>;
  /** Forget this device's access to an event (or to all events). */
  lockEvent(eventId?: string): Promise<void>;
  /** Change the PIN (other devices have to enter the new one). */
  changePin(eventId: string, pin: string): Promise<ActionResult>;

  // Events
  /** Events this device has unlocked. */
  listEvents(): Promise<EventInfo[]>;
  createEvent(input: CreateEventInput): Promise<ActionResult<EventInfo>>;
  deleteEvent(eventId: string): Promise<ActionResult>;

  // Realtime
  subscribe(
    eventId: string,
    onSnapshot: (snap: EventSnapshot | null) => void,
    onStatus?: (s: ConnectionStatus) => void,
  ): () => void;

  // Guest (server-validated)
  registerGuest(eventId: string, guestId: string): Promise<void>;
  submitRequest(eventId: string, input: SubmitInput): Promise<ActionResult<any>>;
  castVote(eventId: string, requestId: string, voterId: string, battleId?: string | null): Promise<ActionResult<any>>;

  // Admin
  admin(eventId: string, action: AdminAction): Promise<ActionResult>;
}
