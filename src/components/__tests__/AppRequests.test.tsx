import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockApproveWalletConnectRequest = jest.fn() as jest.Mock;
const mockApproveProposal = jest.fn() as jest.Mock;
const mockRejectProposal = jest.fn() as jest.Mock;
const mockRejectRequest = jest.fn() as jest.Mock;
const mockOpenLinks = jest.fn() as jest.Mock;
const mockGetWalletConnectState = jest.fn() as jest.Mock;
const mockRefresh = jest.fn(async () => undefined) as jest.Mock;
const mockShowToast = jest.fn() as jest.Mock;
const mockRefreshBalances = jest.fn(async () => undefined) as jest.Mock;
const mockNotifyActivityChanged = jest.fn() as jest.Mock;
const mockOnSettled = jest.fn() as jest.Mock;
let mockSubscriber: () => void;

jest.mock("../../lib/wallet-context", () => ({
  useWallet: () => ({
    state: { dashboardUrl: "https://explorer.example/" },
    refresh: mockRefresh, showToast: mockShowToast,
    refreshBalances: mockRefreshBalances, notifyActivityChanged: mockNotifyActivityChanged,
  }),
}));

jest.mock("@xian-tech/provider", () => ({
  parseXianDappAction: jest.fn(() => null),
}), { virtual: true });

jest.mock("../../lib/walletconnect", () => ({
  approveWalletConnectProposal: (...args: unknown[]) => mockApproveProposal(...args),
  approveWalletConnectRequest: (...args: unknown[]) => mockApproveWalletConnectRequest(...args),
  getWalletConnectState: () => mockGetWalletConnectState(),
  initializeWalletConnect: jest.fn(async () => undefined),
  rejectWalletConnectProposal: (id: number) => mockRejectProposal(id),
  rejectWalletConnectRequest: (id: number) => mockRejectRequest(id),
  onSiteTransactionSettled: (listener: () => void) => mockOnSettled(listener),
  openWalletConnectLinks: (onError: (error: unknown) => void) => mockOpenLinks(onError),
  subscribeWalletConnect: (listener: () => void) => { mockSubscriber = listener; return () => undefined; },
}));

import { AppRequests } from "../AppRequests";

const PROPOSAL = { id: 3, name: "Dapp", url: "https://app.example", chains: ["xian:xian-local"], methods: ["xian_sendCall"] };
const REQUEST = { id: 12, topic: "topic-1", origin: "wc:topic-1", sessionName: "Dapp", request: { method: "xian_sendCall", params: [] } };

function stateWith(partial: Record<string, unknown>) {
  mockGetWalletConnectState.mockImplementation(() => ({
    configured: true,
    sessions: [],
    proposals: [],
    requests: [],
    ...partial,
  }));
}

const readFor = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

async function renderQuestion() {
  const screen = await render(<AppRequests />);
  await readFor(500);
  return screen;
}

describe("AppRequests", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    stateWith({});
    mockOpenLinks.mockReturnValue(() => undefined);
    mockOnSettled.mockReturnValue(() => undefined);
    for (const answer of [mockApproveProposal, mockApproveWalletConnectRequest, mockRejectProposal, mockRejectRequest]) {
      answer.mockImplementation(async () => undefined);
    }
  });

  it("requires an in-app confirmation before broad auto-approval", async () => {
    mockGetWalletConnectState.mockImplementation(() => ({
      configured: true,
      sessions: [],
      proposals: [],
      requests: [
        {
          id: 7,
          topic: "topic-1",
          origin: "wc:topic-1",
          sessionName: "Swap dapp",
          chainId: "xian-local",
          request: { method: "xian_sendCall", params: [] },
          trustSuggestion: {
            label: "Auto-approve this exact currency.transfer",
            description: "Repeat this request with the same arguments.",
            broadLabel: "Auto-approve any currency.transfer",
            broadDescription: "Allow changed arguments.",
            broadWarning: "Broad auto-approval can move funds.",
            exactScope: "exact",
            broadScope: "any",
          },
        },
      ],
    }));

    const screen = await renderQuestion();
    await waitFor(() =>
      expect(screen.getByText("Auto-approve any currency.transfer")).toBeTruthy()
    );

    const switches = screen.getAllByRole("switch");
    await fireEvent(switches[1], "valueChange", true);
    await fireEvent.press(screen.getByText("Approve"));

    expect(screen.getByText("Enable broad auto-approval?")).toBeTruthy();
    expect(mockApproveWalletConnectRequest).not.toHaveBeenCalled();

    // A no leads back to the request, not to a signature.
    await fireEvent.press(screen.getByText("Cancel"));
    expect(screen.queryByText("Enable broad auto-approval?")).toBeNull();
    await fireEvent.press(screen.getByText("Approve"));
    expect(mockApproveWalletConnectRequest).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText("Enable"));

    await waitFor(() =>
      expect(mockApproveWalletConnectRequest).toHaveBeenCalledWith(7, {
        trust: "any",
      })
    );
  });

  it.each([
    [{ status: "scam", origin: "https://evil.example" }, "Known scam domain: https://evil.example. Do not connect."],
    [{ status: "mismatch", origin: "https://evil.example" }, "Domain mismatch: this request came from https://evil.example, not the site the app claims to be."],
    [{ status: "unverified" }, "Unverified domain: WalletConnect could not confirm which site this is."],
    [{ status: "verified", origin: "https://app.example" }, "Verified domain: https://app.example"],
  ])("shows the proposal domain check %j", async (verification, notice) => {
    stateWith({
      proposals: [{
        id: 3,
        name: "Dapp",
        url: "https://app.example",
        chains: ["xian:xian-local"],
        methods: ["xian_sendCall"],
        verification,
      }],
    });

    const screen = await renderQuestion();

    await waitFor(() => expect(screen.getByText(notice)).toBeTruthy());
  });

  it("shows the request domain check, chi and revealed hidden characters", async () => {
    stateWith({
      requests: [{
        id: 8,
        topic: "topic-1",
        origin: "wc:topic-1",
        sessionName: "Swap dapp",
        chainId: "xian-local",
        chi: null,
        verification: { status: "mismatch", origin: "https://evil.example" },
        request: { method: "xian_signMessage", params: { message: "pay alice\u202Eecilab" } },
      }],
    });

    const screen = await renderQuestion();

    await waitFor(() => expect(screen.getByText("Not estimated")).toBeTruthy());
    expect(screen.getByText(/pay alice\[U\+202E\]ecilab/)).toBeTruthy();
    expect(
      screen.getByText("This request contains invisible or text-direction characters. They are shown as [U+XXXX] markers.")
    ).toBeTruthy();
    expect(
      screen.getByText("Domain mismatch: this request came from https://evil.example, not the site the app claims to be.")
    ).toBeTruthy();
  });

  // WalletConnect hands over large integers, and any "123n" a site writes, as BigInt.
  it("shows what is signed also when it holds a large number", async () => {
    stateWith({
      requests: [{
        id: 8, topic: "topic-1", origin: "wc:topic-1", sessionName: "Dapp", chainId: "xian-local", chi: "100",
        request: {
          method: "xian_sendCall",
          params: { intent: { contract: "currency", function: "transfer", kwargs: { to: "mallory", amount: 90071992547409930n, memo: 'a "5n" b' } } }
        },
      }],
    });
    const screen = await renderQuestion();
    const text = String((await screen.findByText(/mallory/)).props.children);
    expect(text).toContain('"amount": 90071992547409930,');
    expect(text).toContain('"memo": "a \\"5n\\" b"');
    expect(screen.queryByText(/object Object/)).toBeNull();
  });

  it("shows the chi a transaction request will use", async () => {
    stateWith({
      requests: [{
        id: 9,
        topic: "topic-1",
        origin: "wc:topic-1",
        sessionName: "Swap dapp",
        chainId: "xian-local",
        chi: "777",
        verification: { status: "verified", origin: "https://app.example" },
        request: { method: "xian_sendCall", params: { intent: {} } },
      }],
    });

    const screen = await renderQuestion();

    await waitFor(() => expect(screen.getByText("777")).toBeTruthy());
    expect(screen.queryByText(/invisible or text-direction/)).toBeNull();
  });

  // Half of a limit's unused chi is charged: the in-app dialog says what the
  // site's limit costs, without rewriting the site's request.
  it("warns what a site's generous chi limit costs, without offering to change it", async () => {
    stateWith({
      requests: [{
        id: 10,
        topic: "topic-1",
        origin: "wc:topic-1",
        sessionName: "Swap dapp",
        chainId: "xian-local",
        chi: "50000",
        chiEstimate: { estimated: 312, supply: 314 },
        chiRate: 20,
        verification: { status: "verified", origin: "https://app.example" },
        request: { method: "xian_sendCall", params: { intent: {} } },
      }],
    });

    const screen = await renderQuestion();

    await waitFor(() => expect(screen.getByText(/x what the call needs \(312 chi\)/)).toBeTruthy());
    expect(screen.queryByText(/Use estimate/)).toBeNull();
  });

  it("connects an app after a yes and says so", async () => {
    stateWith({ proposals: [PROPOSAL] });
    const screen = await renderQuestion();
    await fireEvent.press(screen.getByText("Connect"));
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("App connected.", "success", {}));
    expect(mockApproveProposal).toHaveBeenCalledWith(3, []);
    expect(mockRefresh).toHaveBeenCalled();
  });

  it("says why an app could not be connected", async () => {
    stateWith({ proposals: [PROPOSAL] });
    mockApproveProposal.mockImplementation(async () => { throw new Error("Proposal expired"); });
    const screen = await renderQuestion();
    await fireEvent.press(screen.getByText("Connect"));
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("Proposal expired", "danger"));
  });

  it("turns down a connection and a signature", async () => {
    stateWith({ proposals: [PROPOSAL] });
    const proposal = await renderQuestion();
    await fireEvent.press(proposal.getByText("Reject"));
    await waitFor(() => expect(mockRejectProposal).toHaveBeenCalledWith(3));
    await proposal.unmount();

    stateWith({ requests: [REQUEST] });
    const request = await renderQuestion();
    await fireEvent.press(request.getByText("Reject"));
    await waitFor(() => expect(mockRejectRequest).toHaveBeenCalledWith(12));
    expect(mockApproveProposal).not.toHaveBeenCalled();
    expect(mockApproveWalletConnectRequest).not.toHaveBeenCalled();
  });

  it("says why a no could not be delivered", async () => {
    stateWith({ proposals: [PROPOSAL] });
    mockRejectProposal.mockImplementation(async () => { throw new Error("Relay is away"); });
    const screen = await renderQuestion();
    await fireEvent.press(screen.getByText("Reject"));
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("Relay is away", "danger"));
  });

  it("names the contract and function, and copes with a payload that is not JSON", async () => {
    const { parseXianDappAction } = jest.requireMock<{ parseXianDappAction: jest.Mock }>("@xian-tech/provider");
    parseXianDappAction.mockReturnValue({ contract: "con_dao", function: "vote" });
    stateWith({ requests: [{ ...REQUEST, request: { method: "xian_sendCall", params: 5n } }] });
    const screen = await renderQuestion();
    expect(screen.getByText("con_dao.vote")).toBeTruthy();
    expect(screen.getByText("5")).toBeTruthy();
    parseXianDappAction.mockReturnValue(null);
  });

  it("signs once without a rule, and says why it could not", async () => {
    stateWith({ requests: [REQUEST] });
    const screen = await renderQuestion();
    await fireEvent.press(screen.getByText("Approve"));
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("Request approved.", "success", {}));
    expect(mockApproveWalletConnectRequest).toHaveBeenCalledWith(12, { trust: undefined });

    mockApproveWalletConnectRequest.mockImplementation(async () => { throw new Error("Node is away"); });
    await fireEvent.press(screen.getByText("Approve"));
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("Node is away", "danger"));
  });

  it("links to the transaction an approval sent", async () => {
    stateWith({ requests: [REQUEST] });
    mockApproveWalletConnectRequest.mockImplementation(async () => "ABC123");
    const screen = await renderQuestion();
    await fireEvent.press(screen.getByText("Approve"));
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("Request approved.", "success", {
      action: { label: "View transaction", url: "https://explorer.example/explorer/tx/ABC123" },
    }));
  });

  it("reads balances and history again once a site's transaction is through", async () => {
    const stop = jest.fn();
    mockOnSettled.mockReturnValue(stop);
    const screen = await renderQuestion();
    expect(mockRefreshBalances).not.toHaveBeenCalled();
    (mockOnSettled.mock.calls[0][0] as () => void)();
    expect(mockRefreshBalances).toHaveBeenCalledTimes(1);
    expect(mockNotifyActivityChanged).toHaveBeenCalledWith();
    await screen.unmount();
    expect(stop).toHaveBeenCalled();
  });

  describe("an app that is already connected", () => {
    const at = new Date(2026, 0, 5, 9, 7).getTime();
    const time = new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    const day = new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
    const OLD = { topic: "old", name: "Dapp", url: PROPOSAL.url, connectedAt: at };
    const OTHER = { topic: "other", name: "Dapp", url: "https://other.example", connectedAt: at };

    it.each([["Replace old connection", [3, ["old"]]], ["Keep both", [3, []]]])("asks what to do with it: %s", async (answer, call) => {
      stateWith({ proposals: [PROPOSAL], sessions: [OTHER, OLD] });
      const screen = await renderQuestion();
      expect(screen.getByText(`Dapp is already connected.\n${day}, ${time}`)).toBeTruthy();
      expect(screen.queryByText("Connect")).toBeNull();
      await fireEvent.press(screen.getByText(answer));
      await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("App connected.", "success", {}));
      expect(mockApproveProposal).toHaveBeenCalledWith(...call);
    });

    it("replaces several at once", async () => {
      stateWith({ proposals: [PROPOSAL], sessions: [OLD, { ...OLD, topic: "older" }] });
      const screen = await renderQuestion();
      expect(screen.getByText("Keep all")).toBeTruthy();
      await fireEvent.press(screen.getByText("Replace old connections"));
      await waitFor(() => expect(mockApproveProposal).toHaveBeenCalledWith(3, ["old", "older"]));
    });

    it("can still be rejected", async () => {
      stateWith({ proposals: [PROPOSAL], sessions: [OLD] });
      const screen = await renderQuestion();
      await fireEvent.press(screen.getByText("Reject"));
      await waitFor(() => expect(mockRejectProposal).toHaveBeenCalledWith(3));
      expect(mockApproveProposal).not.toHaveBeenCalled();
    });

    it.each([
      ["another site", { proposals: [PROPOSAL], sessions: [OTHER] }],
      ["sites that give no address", { proposals: [{ ...PROPOSAL, url: undefined }], sessions: [{ ...OLD, url: undefined }] }],
    ])("does not mean %s", async (_name, state) => {
      stateWith(state);
      const screen = await renderQuestion();
      expect(screen.queryByText(/already connected/)).toBeNull();
      await fireEvent.press(screen.getByText("Connect"));
      await waitFor(() => expect(mockApproveProposal).toHaveBeenCalledWith(3, []));
    });
  });

  it("opens links from apps and shows why one failed", async () => {
    await renderQuestion();
    const onError = mockOpenLinks.mock.calls[0][0] as (error: unknown) => void;
    onError(new Error("This link has expired."));
    expect(mockShowToast).toHaveBeenCalledWith("This link has expired.", "danger");
  });

  const SUGGESTION = {
    label: "This exact vote", description: "Same arguments.", broadLabel: "Any vote", broadDescription: "Changed arguments.",
    broadWarning: "Can move funds.", exactScope: "exact", broadScope: "any",
  };
  const FIRST = { ...REQUEST, id: 20, trustSuggestion: SUGGESTION };
  const NEXT = { ...REQUEST, id: 21, trustSuggestion: SUGGESTION };
  const on = (screen: Awaited<ReturnType<typeof render>>) => screen.getAllByRole("switch").map((entry) => entry.props.value);

  it.each([[0, "Approve", "exact"], [1, "Enable", "any"]])("does not carry rule %s over to the next request", async (index, yes, trust) => {
    stateWith({ requests: [FIRST, NEXT] });
    mockApproveWalletConnectRequest.mockImplementation(async () => stateWith({ requests: [NEXT] }));
    const screen = await renderQuestion();
    await fireEvent(screen.getAllByRole("switch")[index], "valueChange", true);
    expect(on(screen)).toEqual([index === 0, index === 1]);
    await fireEvent.press(screen.getByText("Approve"));
    if (yes === "Enable") {
      expect(screen.queryByText("Approve request?")).toBeNull();
      await fireEvent.press(screen.getByText("Enable"));
    }
    await waitFor(() => expect(mockApproveWalletConnectRequest).toHaveBeenCalledWith(20, { trust }));

    await waitFor(() => expect(on(screen)).toEqual([false, false]));
    expect(screen.queryByText("Enable broad auto-approval?")).toBeNull();
    await readFor(500);
    await fireEvent.press(screen.getByText("Approve"));
    await waitFor(() => expect(mockApproveWalletConnectRequest).toHaveBeenLastCalledWith(21, { trust: undefined }));
  });

  const LATER = { ...PROPOSAL, id: 4 };
  const CONNECTED = { topic: "old", name: "Dapp", url: PROPOSAL.url };
  // A site can bring its question up right under a tap that was meant for the page behind it.
  it.each([
    ["Approve", { requests: [FIRST] }, { requests: [NEXT] }, mockApproveWalletConnectRequest],
    ["Connect", { proposals: [PROPOSAL] }, { proposals: [LATER] }, mockApproveProposal],
    ["Replace old connection", { proposals: [PROPOSAL], sessions: [CONNECTED] }, { proposals: [LATER], sessions: [CONNECTED] }, mockApproveProposal],
    ["Keep both", { proposals: [PROPOSAL], sessions: [CONNECTED] }, { proposals: [LATER], sessions: [CONNECTED] }, mockApproveProposal],
  ])("takes %s only once the question has been there for half a second", async (yes, first, next, answer) => {
    stateWith(first);
    const screen = await render(<AppRequests />);
    await fireEvent.press(screen.getByText(yes));
    await readFor(499);
    await fireEvent.press(screen.getByText(yes));
    expect(answer).not.toHaveBeenCalled();

    await readFor(1);

    // The next question starts its own half second.
    stateWith(next);
    await act(async () => { mockSubscriber(); });
    await fireEvent.press(screen.getByText(yes));
    expect(answer).not.toHaveBeenCalled();
    await readFor(500);
    await fireEvent.press(screen.getByText(yes));
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it("takes a rule back when it is switched off again", async () => {
    stateWith({ requests: [FIRST] });
    const screen = await renderQuestion();
    await fireEvent(screen.getAllByRole("switch")[0], "valueChange", true);
    await fireEvent(screen.getAllByRole("switch")[0], "valueChange", false);
    expect(on(screen)).toEqual([false, false]);
  });

  it("takes one answer only", async () => {
    stateWith({ proposals: [PROPOSAL] });
    mockApproveProposal.mockImplementation(() => new Promise(() => undefined));
    const screen = await renderQuestion();
    await fireEvent.press(screen.getByText("Connect"));
    await fireEvent.press(screen.getByText("Reject"));
    expect(mockApproveProposal).toHaveBeenCalledTimes(1);
    expect(mockRejectProposal).not.toHaveBeenCalled();
  });
});
