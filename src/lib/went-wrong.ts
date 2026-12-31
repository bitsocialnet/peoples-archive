// What the reader is told when something went wrong with their account.
import { day } from './format.ts';

export const place = (mac: boolean) => (mac ? 'on this Mac' : 'in this browser');

export const wentWrong = (problem: string, host: string, mac: boolean, retryAt?: number): string => {
  const known: Record<string, string> = {
    name: 'Type a name first.',
    invalid_email: 'That isn’t an email address.',
    invalid_password: 'The password needs at least 8 characters.',
    email_taken: 'That email already has an account. Log in instead.',
    key_taken: 'Your key already has an account. Log in instead.',
    invalid_login: 'That email and password don’t go together.',
    no_account: 'There is no account with that email.',
    unlock_failed: 'That password doesn’t open your key.',
    invalid_code: 'That code isn’t right, or it is too old.',
    invalid_mfa: 'That code isn’t right, or it is too old.',
    antispam_failed: 'The check that you are a person didn’t work. Try again, or turn off anything that blocks Cloudflare.',
    unsupported_antispam: `${host} asks for a check that this app doesn’t know.`,
    check_elsewhere: `${host} checks that you are a person, which only works in a browser. Sign up in the web app, then log in here.`,
    account_disabled: `${host} has closed this account. With the key you saved, you can still write here.`,
    rate_limited: 'Too many tries. Wait a few minutes.',
    connection_restricted:
      'New accounts can’t be made over a VPN, proxy, iCloud Private Relay or datacenter connection. Turn it off and try again. After that you can log in from any connection.',
    connection_check_unavailable: `${host} can’t check your connection right now. Try again in a few minutes.`,
    // The day that it is here when a new day starts in UTC, so the day after it is never too early.
    address_limit: `This connection has reached its limit of new accounts. Log in to an account you have, or try again ${retryAt ? `after ${day(retryAt)}` : 'later'}.`,
    invalid_service: `${host} isn’t an account service.`,
    not_saved: `Your key couldn’t be saved ${place(mac)}, so no account was made.${mac ? '' : ' The browser may be out of space, or this may be a private window.'}`,
    key_changed: 'Your key changed in another window. Try again.',
    hosted_here: 'This Mac has the profile of the key you use now. Move that profile first, or delete it, on your profile page.',
    insecure_page: 'This page isn’t encrypted, so an account can’t work here. Open the app at an address that starts with https.',
  };
  return known[problem] ?? `${host} didn’t answer as expected. Try again later, or continue without email.`;
};
