export interface OnlineUser {
  email: string;
  key: string;
  lastSeen: number;
  online: boolean;
}

export interface PhotoMessage {
  id: string;
  from: string;
  to: string;
  name: string;
  dataUrl: string;
  size: number;
  createdAt: number;
}
