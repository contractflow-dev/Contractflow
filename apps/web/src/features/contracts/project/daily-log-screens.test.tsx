// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  EEquipmentCondition,
  ESiteDailyLogStatus,
  EWeatherCondition,
} from "@contractflow/contracts-schema";
import { formatCalendarDate } from "@/lib/format";
import type { SiteDailyLogDetail } from "@/services/dailyLogsApi";
import {
  loaded,
  mutation,
  noPermissions,
  page,
  projectContext,
  submitterPermissions,
} from "./project-fixtures";
import { DailyLogDetail } from "./daily-log-detail";
import { LogCalendar } from "./project-daily-logs";

vi.setConfig({ testTimeout: 20_000 });

const mocks = vi.hoisted(() => ({
  log: vi.fn(),
  submit: vi.fn(),
  correct: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/services/dailyLogsApi", () => ({
  useGetDailyLogQuery: mocks.log,
  useGetProjectSitesQuery: () =>
    loaded(
      page([
        {
          id: "site-1",
          siteCode: "PS-1",
          name: "Pump station",
          status: "active",
        },
      ]),
    ),
  useSubmitDailyLogMutation: () => mutation(mocks.submit),
  useCorrectDailyLogMutation: () => mutation(mocks.correct),
  useDiscardDailyLogMutation: () => mutation(vi.fn()),
  useCreateDailyLogMutation: () => mutation(vi.fn()),
  useUpdateDailyLogMutation: () => mutation(vi.fn()),
  useLazyGetDailyLogCopyForwardQuery: () => [vi.fn(), { isFetching: false }],
}));
vi.mock("@/services/documentsApi", () => ({
  useCreateDocumentDownloadUrlMutation: () => mutation(vi.fn()),
  useGetContractDocumentsQuery: () => loaded(page([])),
}));
vi.mock("@/hooks/use-user-time-zone", () => ({ useUserTimeZone: () => "UTC" }));
vi.mock("@/lib/notify", () => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));
vi.mock("./milestone-submission-form", () => ({
  EvidenceUpload: () => null,
  isEligibleEvidence: () => true,
}));

const writer = { ...submitterPermissions, canWriteLogs: true };

function log(overrides: Partial<SiteDailyLogDetail> = {}): SiteDailyLogDetail {
  return {
    id: "01J000000000000000000LOG01",
    contractId: "contract-1",
    contractSiteId: "site-1",
    contractPartyId: "party-contractor",
    logDate: "2027-01-08",
    status: ESiteDailyLogStatus.SUBMITTED,
    version: 1,
    supersedesLogId: null,
    correctionReason: null,
    weatherCondition: EWeatherCondition.RAINY,
    temperatureCelsius: 28,
    weatherDelayMinutes: 90,
    delayMinutes: 0,
    delayCause: null,
    workPerformed: "Laid pipe.",
    workPlannedNext: null,
    issuesAndDelays: null,
    workerCount: 5,
    labourMinutes: 2400,
    createdById: "m-lead",
    submittedAt: "2027-01-08T18:00:00.000Z",
    submittedById: "m-lead",
    createdAt: "2027-01-08T08:00:00.000Z",
    updatedAt: "2027-01-08T18:00:00.000Z",
    labour: [
      {
        trade: "Pipe fitters",
        workerCount: 5,
        minutesWorked: 480,
        remarks: null,
      },
    ],
    equipment: [
      {
        equipmentName: "Crane",
        equipmentTag: "CR-1",
        quantity: 1,
        minutesOperated: 300,
        minutesIdle: 60,
        condition: EEquipmentCondition.GOOD,
        remarks: null,
      },
    ],
    visitors: [],
    attachments: [],
    versions: [
      {
        id: "01J000000000000000000LOG01",
        version: 1,
        status: ESiteDailyLogStatus.SUBMITTED,
        submittedAt: "2027-01-08T18:00:00.000Z",
        correctionReason: null,
      },
    ],
    ...overrides,
  } as SiteDailyLogDetail;
}

beforeEach(() => {
  mocks.submit.mockReset().mockResolvedValue({ data: log() });
  mocks.correct.mockReset().mockResolvedValue({
    data: log({ id: "01J000000000000000000LOG02", version: 2 }),
  });
  mocks.push.mockReset();
});
afterEach(cleanup);

describe("DailyLogDetail", () => {
  it("shows the day's weather, delays and lines", () => {
    mocks.log.mockReturnValue(loaded(log()));
    render(
      <DailyLogDetail
        project={projectContext(noPermissions)}
        logId="01J000000000000000000LOG01"
      />,
    );
    expect(screen.getByText("PS-1 · Pump station")).toBeTruthy();
    expect(screen.getByText("1 h 30 min")).toBeTruthy();
    expect(
      screen.getByRole("table", { name: /Labour \(5 workers, 40 h in all\)/ }),
    ).toBeTruthy();
    expect(screen.getByText("Crane")).toBeTruthy();
    // A reader can't change it.
    expect(
      screen.queryByRole("button", { name: "Correct this log" }),
    ).toBeNull();
  });

  it("lets the contractor submit a draft", async () => {
    mocks.log.mockReturnValue(
      loaded(
        log({
          status: ESiteDailyLogStatus.DRAFT,
          submittedAt: null,
          submittedById: null,
        }),
      ),
    );
    const user = userEvent.setup({ delay: null });
    render(
      <DailyLogDetail
        project={projectContext(writer)}
        logId="01J000000000000000000LOG01"
      />,
    );
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Submit" }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Submit",
      }),
    );
    await waitFor(() =>
      expect(mocks.submit).toHaveBeenCalledWith({
        companyId: "company-1",
        contractId: "contract-1",
        logId: "01J000000000000000000LOG01",
      }),
    );
  });

  it("corrects a submitted log only with a reason, then opens the new version", async () => {
    mocks.log.mockReturnValue(loaded(log()));
    const user = userEvent.setup({ delay: null });
    render(
      <DailyLogDetail
        project={projectContext(writer)}
        logId="01J000000000000000000LOG01"
      />,
    );
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Correct this log" }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Start correction" }),
    );
    expect(
      within(dialog).getByText("Say why the log needs correcting."),
    ).toBeTruthy();
    await user.type(
      within(dialog).getByLabelText(/What needs correcting/),
      "Wrong worker count.",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Start correction" }),
    );
    await waitFor(() =>
      expect(mocks.correct).toHaveBeenCalledWith({
        companyId: "company-1",
        contractId: "contract-1",
        logId: "01J000000000000000000LOG01",
        body: { reason: "Wrong worker count." },
      }),
    );
    expect(mocks.push).toHaveBeenCalledWith(
      expect.stringContaining("01J000000000000000000LOG02"),
    );
  });

  it("marks a superseded version and lists every version", () => {
    mocks.log.mockReturnValue(
      loaded(
        log({
          status: ESiteDailyLogStatus.SUPERSEDED,
          versions: [
            {
              id: "01J000000000000000000LOG01",
              version: 1,
              status: ESiteDailyLogStatus.SUPERSEDED,
              submittedAt: null,
              correctionReason: null,
            },
            {
              id: "01J000000000000000000LOG02",
              version: 2,
              status: ESiteDailyLogStatus.SUBMITTED,
              submittedAt: null,
              correctionReason: "Wrong count",
            },
          ],
        }),
      ),
    );
    render(
      <DailyLogDetail
        project={projectContext(writer)}
        logId="01J000000000000000000LOG01"
      />,
    );
    expect(screen.getByText(/A later version corrects this log/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Version 2" })).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Correct this log" }),
    ).toBeNull();
  });
});

describe("LogCalendar", () => {
  it("labels each site-day and opens what was clicked", async () => {
    const onOpen = vi.fn();
    const user = userEvent.setup({ delay: null });
    render(
      <LogCalendar
        siteName={() => "Pump station"}
        onOpen={onOpen}
        days={[
          {
            logDate: "2027-01-08",
            contractSiteId: "site-1",
            logId: "log-1",
            status: ESiteDailyLogStatus.SUBMITTED,
            missing: false,
          },
          {
            logDate: "2027-01-09",
            contractSiteId: "site-1",
            logId: null,
            status: null,
            missing: true,
          },
        ]}
      />,
    );
    expect(
      screen.getByRole("button", {
        name: `Pump station, ${formatCalendarDate("2027-01-08")}: Submitted`,
      }),
    ).toBeTruthy();
    await user.click(
      screen.getByRole("button", {
        name: `Pump station, ${formatCalendarDate("2027-01-09")}: Missing`,
      }),
    );
    expect(onOpen).toHaveBeenCalledWith(
      expect.objectContaining({ logDate: "2027-01-09", missing: true }),
    );
  });

  it("explains when no site takes logs", () => {
    render(<LogCalendar days={[]} siteName={() => ""} onOpen={vi.fn()} />);
    expect(screen.getByText(/No active sites/)).toBeTruthy();
  });
});
