import { AppState, type AppStateStatus } from "react-native";
import { observeSessionExpiry, onUse } from "../session-expiry";
it("locks at the active session deadline and cancels superseded deadlines", () => {
  jest.useFakeTimers();
  try {
    const expire = jest.fn();
    const first = observeSessionExpiry({ current: Date.now() + 500 }, expire);
    first();
    const last = observeSessionExpiry({ current: Date.now() + 1000 }, expire);
    jest.advanceTimersByTime(999); expect(expire).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1); expect(expire).toHaveBeenCalledTimes(1); last();
  } finally { jest.useRealTimers(); }
});
it("follows a deadline that moves", () => {
  jest.useFakeTimers();
  const expire = jest.fn(), deadline = { current: Date.now() + 1000 };
  const stop = observeSessionExpiry(deadline, expire);
  jest.advanceTimersByTime(900); deadline.current += 500;
  jest.advanceTimersByTime(599); expect(expire).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1); expect(expire).toHaveBeenCalledTimes(1);
  stop();
  jest.useRealTimers();
});
it("locks before revealing private UI on foreground after a suspended deadline", () => {
  jest.useFakeTimers();
  let resumed!: (change: AppStateStatus) => void; const remove = jest.fn();
  const subscribe = jest.spyOn(AppState, "addEventListener").mockImplementation((_event, fn) => { resumed = fn; return { remove }; });
  try {
    const expire = jest.fn(), end = Date.now() + 1000, stop = observeSessionExpiry({ current: end }, expire);
    resumed("active"); expect(expire).not.toHaveBeenCalled();
    jest.setSystemTime(end + 1); resumed("active"); expect(expire).toHaveBeenCalledTimes(1); stop(); expect(remove).toHaveBeenCalled();
  } finally { subscribe.mockRestore(); jest.useRealTimers(); }
});

it("notes a use at once, and then at most every ten seconds", () => {
  jest.useFakeTimers();
  const extend = jest.fn();
  const use = onUse(extend);
  use(); use();
  jest.advanceTimersByTime(9_999); use();
  expect(extend).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(1); use();
  expect(extend).toHaveBeenCalledTimes(2);
  jest.useRealTimers();
});
