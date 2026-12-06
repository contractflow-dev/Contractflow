import { describe, expect, it } from "vitest";
import type {
  ICompanyAccessResponse,
  ICompanyTeamSummaryResponse,
} from "@contractflow/contracts-schema";
import { setActiveWorkspaceId } from "@/features/workspace";
import { authApi, type UserProfile } from "@/services/authApi";
import { companiesApi } from "@/services/companiesApi";
import { store } from "../index";

const user = { id: "user-1" } as UserProfile;
const companies = [] as ICompanyAccessResponse[];
const teamArgs = { companyId: "company-a" };
const team = { members: 3 } as unknown as ICompanyTeamSummaryResponse;

function seedCache() {
  store.dispatch(
    authApi.util.upsertQueryData("getCurrentUser", undefined, user),
  );
  store.dispatch(
    companiesApi.util.upsertQueryData("getCompanies", undefined, companies),
  );
  store.dispatch(
    companiesApi.util.upsertQueryData("getCompanyTeamSummary", teamArgs, team),
  );
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const teamSummary = () =>
  companiesApi.endpoints.getCompanyTeamSummary.select(teamArgs)(
    store.getState(),
  ).data;

describe("switching company", () => {
  it("keeps the cache when the first company is chosen", async () => {
    seedCache();
    await flush();
    store.dispatch(setActiveWorkspaceId("company-a"));
    await flush();
    expect(teamSummary()).toEqual(team);
  });

  it("clears data loaded under the previous company, but not the user", async () => {
    seedCache();
    await flush();
    store.dispatch(setActiveWorkspaceId("company-b"));
    await flush();
    expect(teamSummary()).toBeUndefined();
    expect(
      authApi.endpoints.getCurrentUser.select()(store.getState()).data,
    ).toEqual(user);
    expect(
      companiesApi.endpoints.getCompanies.select()(store.getState()).data,
    ).toEqual(companies);
  });
});
