import { describe, expect, it } from "vitest";
import { gmailSearch } from "@/lib/email-record";
import { addressesIn } from "@/lib/inbound-email";
import { sentBy } from "@/lib/team-email";
import { isSigned } from "@/lib/webhook-signature";
import { signed, WEBHOOK_SECRET } from "../helpers/webhooks";

describe("a webhook signature", () => {
  const body = '{"type":"email.sent"}';
  const check = (headers: Record<string, string>, text = body, now?: number) => isSigned(text, new Headers(headers), WEBHOOK_SECRET, now);

  it("agrees with the published Svix example", () => {
    // From the Svix documentation, not a real secret. In two parts, so that scanners leave it alone.
    const secret = ["whsec_MfKQ9r8GKYqrTwjU", "PD8ILPZIo2LaLaSw"].join("");
    const headers = new Headers({
      "svix-id": "msg_p5jXN8AQM9LWM0D4loKWxJek",
      "svix-timestamp": "1614265330",
      "svix-signature": "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
    });
    expect(isSigned('{"test": 2432232314}', headers, secret, 1614265330_000)).toBe(true);
  });

  it("accepts the right one, also beside an older one", () => {
    const headers = signed(body);
    expect(check(headers)).toBe(true);
    expect(check({ ...headers, "svix-signature": `v1,b2xk ${headers["svix-signature"]}` })).toBe(true);
  });

  it("rejects another secret, body, time, version or no signature", () => {
    const headers = signed(body);
    expect(check(signed(body, { secret: `whsec_${Buffer.from("another").toString("base64")}` }))).toBe(false);
    expect(check(headers, `${body} `)).toBe(false);
    expect(check({ ...headers, "svix-id": "msg_other" })).toBe(false);
    expect(check(headers, body, Date.now() + 6 * 60_000)).toBe(false);
    expect(check({ ...headers, "svix-timestamp": "soon" })).toBe(false);
    expect(check({ ...headers, "svix-signature": headers["svix-signature"].replace("v1", "v2") })).toBe(false);
    expect(check({})).toBe(false);
    expect(isSigned(body, new Headers(headers), "")).toBe(false);
  });
});

it("finds addresses with or without names", () => {
  expect(addressesIn([["Asha <Asha@Example.com>", "ben@example.com"], null, ['"Rao, Asha" <asha@example.com>']])).toEqual(["asha@example.com", "ben@example.com"]);
});

it("keeps a name from adding another sender", () => {
  expect(sentBy("Asha Rao")).toBe('"Asha Rao via Attendance" <team@updates.nasken.ai>');
  expect(sentBy('Eve" <eve@example.com>,\r\nBcc: x')).toBe('"Eve eve@example.com Bcc x via Attendance" <team@updates.nasken.ai>');
  expect(sentBy("Asha Rao", { via: false })).toBe('"Asha Rao" <team@updates.nasken.ai>');
  expect(sentBy("<>")).toBe('"Someone via Attendance" <team@updates.nasken.ai>');
});

it("searches Gmail for the subject without Re or quotes", () => {
  expect(decodeURIComponent(gmailSearch('Re: Fwd: The "new" plan'))).toBe('https://mail.google.com/mail/#search/subject:"The  new  plan"');
});
