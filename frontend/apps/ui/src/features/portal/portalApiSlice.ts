import {apiSlice} from "@/features/api/slice"
import type {NodeType, Paginated} from "@/types"

export type PortalRoot = {
  id: string
  title: string
}

export type PortalNewsAttachment = {
  node_id: string | null
  handbook_article_id: string | null
  title: string
  ctype: string
}

export type PortalNewsAttachmentIn = {
  node_id?: string
  handbook_article_id?: string
}

export type DocumentNewsRef = {
  id: string
  title: string
  category: string | null
  is_archived: boolean
}

export type PortalFeedSection = "active" | "archive" | "pinned"

export type PortalNewsItem = {
  id: string
  title: string
  body: string
  category: string | null
  is_pinned: boolean
  pinned_by_me: boolean
  is_archived: boolean
  expires_at: string | null
  created_at: string
  updated_at: string
  author_id: string | null
  author_username: string
  attachments: PortalNewsAttachment[]
}

export type PortalNodesArgs = {
  parentId: string
  page_number?: number
  page_size?: number
  filter?: string
}

/** RTK Query tags to refresh portal folder listings after node changes. */
export function portalNodesInvalidationTags(parentId?: string) {
  const tags: Array<{type: "PortalNodes"; id: string}> = [
    {type: "PortalNodes", id: "LIST"}
  ]
  if (parentId) {
    tags.push({type: "PortalNodes", id: parentId})
  }
  return tags
}

const injected = apiSlice.injectEndpoints({
  endpoints: builder => ({
    getPortalRoot: builder.query<PortalRoot, void>({
      query: () => "/portal/root",
      providesTags: [{type: "PortalRoot", id: "ROOT"}]
    }),
    getPortalNodes: builder.query<Paginated<NodeType>, PortalNodesArgs>({
      query: ({
        parentId,
        page_number = 1,
        page_size = 50,
        filter
      }) => {
        const sp = new URLSearchParams({
          page_number: String(page_number),
          page_size: String(page_size)
        })
        if (filter) {
          sp.set("filter", filter)
        }
        return `/portal/nodes/${parentId}?${sp.toString()}`
      },
      providesTags: (_res, _err, arg) => [
        {type: "PortalNodes", id: "LIST"},
        {type: "PortalNodes", id: arg.parentId}
      ]
    }),
    getPortalFeed: builder.query<
      Paginated<PortalNewsItem>,
      {
        page?: number
        page_size?: number
        category?: string
        section?: PortalFeedSection
        order?: "default" | "personal"
      }
    >({
      query: ({
        page = 1,
        page_size = 50,
        category,
        section = "active",
        order = "default"
      } = {}) => {
        const sp = new URLSearchParams({
          page: String(page),
          page_size: String(page_size),
          section,
          order
        })
        if (category) {
          sp.set("category", category)
        }
        return `/portal/feed?${sp.toString()}`
      },
      providesTags: [{type: "PortalFeed", id: "LIST"}]
    }),
    getPortalFeedCategories: builder.query<string[], {section?: PortalFeedSection}>({
      query: ({section = "active"} = {}) =>
        `/portal/feed/categories?section=${section}`,
      providesTags: [{type: "PortalFeed", id: "CATEGORIES"}]
    }),
    listDocumentNews: builder.query<DocumentNewsRef[], string>({
      query: documentId => `/portal/feed/by-document/${documentId}`,
      providesTags: [{type: "PortalFeed", id: "LIST"}]
    }),
    createPortalNews: builder.mutation<
      PortalNewsItem,
      {
        title: string
        body: string
        category?: string | null
        is_pinned?: boolean
        expires_at: string
        attachments: PortalNewsAttachmentIn[]
      }
    >({
      query: body => ({
        url: "/portal/feed",
        method: "POST",
        body
      }),
      invalidatesTags: [
        {type: "PortalFeed", id: "LIST"},
        {type: "PortalFeed", id: "CATEGORIES"}
      ]
    }),
    updatePortalNews: builder.mutation<
      PortalNewsItem,
      {
        id: string
        title?: string
        body?: string
        category?: string | null
        is_pinned?: boolean
        expires_at?: string | null
        attachment_node_ids?: string[]
        attachments?: PortalNewsAttachmentIn[]
      }
    >({
      query: ({id, ...patch}) => ({
        url: `/portal/feed/${id}`,
        method: "PATCH",
        body: patch
      }),
      invalidatesTags: [
        {type: "PortalFeed", id: "LIST"},
        {type: "PortalFeed", id: "CATEGORIES"}
      ]
    }),
    setPortalNewsPin: builder.mutation<
      PortalNewsItem,
      {id: string; pinned: boolean}
    >({
      query: ({id, pinned}) => ({
        url: `/portal/feed/${id}/pin`,
        method: "PUT",
        body: {pinned}
      }),
      invalidatesTags: [{type: "PortalFeed", id: "LIST"}]
    }),
    deletePortalNews: builder.mutation<void, string>({
      query: id => ({
        url: `/portal/feed/${id}`,
        method: "DELETE"
      }),
      invalidatesTags: [
        {type: "PortalFeed", id: "LIST"},
        {type: "PortalFeed", id: "CATEGORIES"}
      ]
    })
  })
})

export const {
  useGetPortalRootQuery,
  useGetPortalNodesQuery,
  useLazyGetPortalNodesQuery,
  useGetPortalFeedQuery,
  useGetPortalFeedCategoriesQuery,
  useListDocumentNewsQuery,
  useCreatePortalNewsMutation,
  useUpdatePortalNewsMutation,
  useSetPortalNewsPinMutation,
  useDeletePortalNewsMutation
} = injected
