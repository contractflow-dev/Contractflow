import { createListenerMiddleware } from "@reduxjs/toolkit";
import { api } from "@/services/api";
import { authApi } from "@/services/authApi";
import { companiesApi } from "@/services/companiesApi";
import type { AppDispatch, RootState } from "./index";

/**
 * Clears the API cache when the user switches from one company to another,
 * so nothing loaded under the previous company can be shown under the next.
 * Scoped endpoints already key their cache on the company, so this is the
 * second line of defence the engineering rules ask for (section 4.3).
 *
 * The signed-in user and their list of companies don't depend on the active
 * company; they are put back straight away so the app doesn't flash back to
 * its loading state. Choosing the first company (from none) clears nothing.
 */
export const companySwitchListener = createListenerMiddleware();

companySwitchListener.startListening.withTypes<RootState, AppDispatch>()({
  predicate: (_action, current, previous) => {
    const before = previous.workspace.activeWorkspaceId;
    return before !== null && before !== current.workspace.activeWorkspaceId;
  },
  effect: (_action, { dispatch, getOriginalState }) => {
    const state = getOriginalState();
    const user = authApi.endpoints.getCurrentUser.select()(state).data;
    const companies = companiesApi.endpoints.getCompanies.select()(state).data;
    dispatch(api.util.resetApiState());
    if (user) {
      dispatch(authApi.util.upsertQueryData("getCurrentUser", undefined, user));
    }
    if (companies) {
      dispatch(
        companiesApi.util.upsertQueryData("getCompanies", undefined, companies),
      );
    }
  },
});
