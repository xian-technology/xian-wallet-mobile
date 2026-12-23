import { toastTime } from "../toast-time";

it("leaves an error, or a link to press, longer than news", () => {
  const news = toastTime("success");
  expect(toastTime("info")).toBe(news);
  expect(toastTime("danger")).toBeGreaterThan(news);
  expect(toastTime("success", { label: "View" })).toBe(toastTime("danger"));
});
