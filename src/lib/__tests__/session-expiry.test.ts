import { AppState, type AppStateStatus } from "react-native";
import { observeSessionExpiry } from "../session-expiry";
it("locks at the active session deadline and cancels superseded deadlines", () => {
  jest.useFakeTimers();
  try {
    const expire = jest.fn();
    const first = observeSessionExpiry(Date.now() + 500, expire);
    first();
    const last = observeSessionExpiry(Date.now() + 1000, expire);
    jest.advanceTimersByTime(999); expect(expire).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1); expect(expire).toHaveBeenCalledTimes(1); last();
  } finally { jest.useRealTimers(); }
});
it("locks before revealing private UI on foreground after a suspended deadline", () => {
  jest.useFakeTimers();
  let resumed!: (change: AppStateStatus) => void; const remove = jest.fn();
  const subscribe = jest.spyOn(AppState, "addEventListener").mockImplementation((_event, fn) => { resumed = fn; return { remove }; });
  try {
    const expire = jest.fn(), end = Date.now() + 1000, stop = observeSessionExpiry(end, expire);
    resumed("active"); expect(expire).not.toHaveBeenCalled();
    jest.setSystemTime(end + 1); resumed("active"); expect(expire).toHaveBeenCalledTimes(1); stop(); expect(remove).toHaveBeenCalled();
  } finally { subscribe.mockRestore(); jest.useRealTimers(); }
});
