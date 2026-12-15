import type {
  ContractGroup,
  ContractGroupContract,
  ContractGroupMembership,
  ContractGroupOverview,
  CreateContractGroupRequest,
  IPaginatedResponse,
  IPaginationQuery,
  UpdateContractGroupRequest,
} from "@contractflow/contracts-schema";
import { api, companyCollectionRoute, contractRoute } from "./api";

export type {
  ContractGroup,
  ContractGroupContract,
  ContractGroupCurrencyTotals,
  ContractGroupMembership,
  ContractGroupFinancials,
  ContractGroupOverview,
} from "@contractflow/contracts-schema";

interface CompanyScope {
  companyId: string;
}
type OneGroup = CompanyScope & { groupId: string };
type OneContract = CompanyScope & { contractId: string };

/**
 * Every group read shares one tag: a change to any group, or to which group
 * a contract is in, refreshes the lists, overviews and memberships. The
 * company is in every cache key, so groups never show under another company.
 */
const TAG = { type: "ContractGroup" as const, id: "LIST" };
const changed = (error: unknown) => (error ? [] : [TAG]);

const groups = (companyId: string, path = "") =>
  companyCollectionRoute(companyId, `/contract-groups${path}`);

/**
 * A company's own contract groups (`/contract-groups`) and the group a
 * contract is in (`/contract/group`). Members read them; only Company
 * Administrators change them. The API limits every figure to the contracts
 * the reader may see.
 */
export const contractGroupsApi = api
  .enhanceEndpoints({ addTagTypes: ["ContractGroup"] })
  .injectEndpoints({
    endpoints: (builder) => ({
      getContractGroups: builder.query<
        IPaginatedResponse<ContractGroup>,
        CompanyScope & IPaginationQuery
      >({
        query: ({ companyId, ...params }) => ({
          ...groups(companyId),
          params,
        }),
        providesTags: [TAG],
      }),

      getContractGroupOverview: builder.query<ContractGroupOverview, OneGroup>({
        query: ({ companyId, groupId }) =>
          groups(companyId, `/${groupId}/overview`),
        providesTags: [TAG],
      }),

      getContractGroupContracts: builder.query<
        IPaginatedResponse<ContractGroupContract>,
        OneGroup & IPaginationQuery
      >({
        query: ({ companyId, groupId, ...params }) => ({
          ...groups(companyId, `/${groupId}/contracts`),
          params,
        }),
        providesTags: [TAG],
      }),

      createContractGroup: builder.mutation<
        ContractGroup,
        CompanyScope & { body: CreateContractGroupRequest }
      >({
        query: ({ companyId, body }) => ({
          ...groups(companyId),
          method: "POST",
          body,
        }),
        invalidatesTags: (_r, error) => changed(error),
      }),

      updateContractGroup: builder.mutation<
        ContractGroup,
        OneGroup & { body: UpdateContractGroupRequest }
      >({
        query: ({ companyId, groupId, body }) => ({
          ...groups(companyId, `/${groupId}`),
          method: "PATCH",
          body,
        }),
        invalidatesTags: (_r, error) => changed(error),
      }),

      deleteContractGroup: builder.mutation<void, OneGroup>({
        query: ({ companyId, groupId }) => ({
          ...groups(companyId, `/${groupId}`),
          method: "DELETE",
        }),
        invalidatesTags: (_r, error) => changed(error),
      }),

      getContractGroupMembership: builder.query<
        ContractGroupMembership,
        OneContract
      >({
        query: ({ companyId, contractId }) =>
          contractRoute(companyId, contractId, "/group"),
        providesTags: [TAG],
      }),

      assignContractGroup: builder.mutation<
        ContractGroupMembership,
        OneContract & { groupId: string }
      >({
        query: ({ companyId, contractId, groupId }) => ({
          ...contractRoute(companyId, contractId, "/group"),
          method: "PUT",
          body: { groupId },
        }),
        invalidatesTags: (_r, error) => changed(error),
      }),

      /**
       * The same request, for adding many contracts in turn: it refreshes
       * nothing itself. Call `refreshContractGroups` once the batch ends.
       */
      assignContractGroupInBatch: builder.mutation<
        ContractGroupMembership,
        OneContract & { groupId: string }
      >({
        query: ({ companyId, contractId, groupId }) => ({
          ...contractRoute(companyId, contractId, "/group"),
          method: "PUT",
          body: { groupId },
        }),
      }),

      /** Takes a contract out of its group without refreshing; see above. */
      unassignContractGroupInBatch: builder.mutation<void, OneContract>({
        query: ({ companyId, contractId }) => ({
          ...contractRoute(companyId, contractId, "/group"),
          method: "DELETE",
        }),
      }),

      unassignContractGroup: builder.mutation<void, OneContract>({
        query: ({ companyId, contractId }) => ({
          ...contractRoute(companyId, contractId, "/group"),
          method: "DELETE",
        }),
        invalidatesTags: (_r, error) => changed(error),
      }),
    }),
  });

export const {
  useGetContractGroupsQuery,
  useGetContractGroupOverviewQuery,
  useGetContractGroupContractsQuery,
  useCreateContractGroupMutation,
  useUpdateContractGroupMutation,
  useDeleteContractGroupMutation,
  useGetContractGroupMembershipQuery,
  useLazyGetContractGroupMembershipQuery,
  useAssignContractGroupMutation,
  useAssignContractGroupInBatchMutation,
  useUnassignContractGroupMutation,
  useUnassignContractGroupInBatchMutation,
} = contractGroupsApi;

/** Refreshes every group read, after a batch of changes. */
export const refreshContractGroups = () =>
  contractGroupsApi.util.invalidateTags([TAG]);
