declare namespace App {
  interface Locals {
    adminSession?: import('./lib/auth/session.ts').AdminSession;
  }
}
