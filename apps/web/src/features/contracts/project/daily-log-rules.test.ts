import { describe, expect, it, vi } from "vitest";
import { EWeatherCondition } from "@contractflow/contracts-schema";
import {
  calendarWindow,
  formatMinutes,
  hoursToMinutes,
  minutesToHours,
} from "./daily-log-rules";

vi.mock("@/services/dailyLogsApi", () => ({}));
vi.mock("@/services/documentsApi", () => ({}));
vi.mock("./milestone-submission-form", () => ({
  EvidenceUpload: () => null,
  isEligibleEvidence: () => true,
}));
const { toDailyLogRequest } = await import("./daily-log-form");

describe("daily log time", () => {
  it("reads hours as typed and refuses more than a day", () => {
    expect(hoursToMinutes("7.5")).toBe(450);
    expect(hoursToMinutes("")).toBe(0);
    expect(hoursToMinutes("0.25")).toBe(15);
    expect(hoursToMinutes("25")).toBeNull();
    expect(hoursToMinutes("abc")).toBeNull();
    expect(minutesToHours(450)).toBe("7.5");
    expect(minutesToHours(0)).toBe("");
  });

  it("writes minutes in words", () => {
    expect(formatMinutes(0)).toBe("None");
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(480)).toBe("8 h");
    expect(formatMinutes(450)).toBe("7 h 30 min");
  });

  it("shows the two weeks ending on a day", () => {
    expect(calendarWindow("2027-01-14")).toEqual({
      fromDay: "2027-01-01",
      toDay: "2027-01-14",
    });
    expect(calendarWindow("2027-01-14", 7)).toEqual({
      fromDay: "2027-01-08",
      toDay: "2027-01-14",
    });
  });
});

const base = {
  siteId: "site-1",
  logDate: "2027-01-08",
  weather: EWeatherCondition.RAINY,
  temperature: "28",
  weatherDelay: "1.5",
  delay: "",
  delayCause: "",
  workPerformed: "Laid pipe.",
  workPlannedNext: "",
  issues: "",
  labour: [{ trade: "Pipe fitters", workers: "5", hours: "8", remarks: "" }],
  equipment: [],
  visitors: [
    {
      firstName: "Ada",
      lastName: "Okafor",
      organization: "",
      purpose: "",
      timeIn: "09:00",
      timeOut: "10:15",
    },
  ],
  attachments: ["doc-1"],
};

describe("toDailyLogRequest", () => {
  it("sends minutes, signed numbers and trimmed text", () => {
    expect(toDailyLogRequest(base).request).toMatchObject({
      contractSiteId: "site-1",
      logDate: "2027-01-08",
      temperatureCelsius: 28,
      weatherDelayMinutes: 90,
      delayMinutes: 0,
      labour: [
        {
          trade: "Pipe fitters",
          workerCount: 5,
          minutesWorked: 480,
          remarks: null,
        },
      ],
      visitors: [
        {
          firstName: "Ada",
          lastName: "Okafor",
          organization: null,
          purpose: null,
          timeIn: "09:00",
          timeOut: "10:15",
        },
      ],
      attachments: [{ documentId: "doc-1" }],
    });
  });

  it("asks for the site, the day and the work", () => {
    const { errors } = toDailyLogRequest({
      ...base,
      siteId: "",
      logDate: "",
      workPerformed: " ",
    });
    expect(Object.keys(errors ?? {}).sort()).toEqual([
      "logDate",
      "siteId",
      "workPerformed",
    ]);
  });

  it("checks each line", () => {
    expect(
      toDailyLogRequest({
        ...base,
        labour: [{ trade: "", workers: "0", hours: "8", remarks: "" }],
      }).errors,
    ).toHaveProperty("labour.0");
    expect(
      toDailyLogRequest({
        ...base,
        visitors: [
          {
            firstName: "A",
            lastName: "B",
            organization: "",
            purpose: "",
            timeIn: "12:00",
            timeOut: "11:00",
          },
        ],
      }).errors?.["visitors.0"],
    ).toMatch(/leave before arriving/);
    expect(
      toDailyLogRequest({
        ...base,
        equipment: [
          {
            name: "Crane",
            tag: "",
            quantity: "1",
            operated: "20",
            idle: "5",
            condition: "good" as never,
          },
        ],
      }).errors?.["equipment.0"],
    ).toMatch(/24 hours/);
  });
});
