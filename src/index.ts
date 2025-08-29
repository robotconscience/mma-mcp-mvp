import { z } from "zod";
import { McpServer } from "../node_modules/@modelcontextprotocol/sdk/dist/esm/server/mcp.js";
import { StdioServerTransport } from "../node_modules/@modelcontextprotocol/sdk/dist/esm/server/stdio.js";
import { fetch } from "undici";

// --- Constants ---------------------------------------------------------------
const BASE = "https://collectionapi.metmuseum.org/public/collection/v1";

// Utility: tiny fetch wrapper with helpful errors
async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { "User-Agent": "mcp-metmuseum/0.1" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json() as Promise<T>;
}

// Schemas for tool inputs
const ListDepartmentsInput = z.object({});

const SearchObjectsInput = z.object({
  q: z.string().min(1, "q is required"),
  // Optional Met filters
  isHighlight: z.boolean().optional(),
  departmentId: z.number().int().optional(),
  isOnView: z.boolean().optional(),
  artistOrCulture: z.boolean().optional(),
  medium: z.string().optional(),
  hasImages: z.boolean().optional(),
  geoLocation: z.string().optional(),
  dateBegin: z.number().int().optional(),
  dateEnd: z.number().int().optional(),
  // Pagination helper (client-side): trim long lists
  max: z.number().int().min(1).max(50).default(10)
});

const GetObjectInput = z.object({
  objectID: z.number().int()
});

// Minimal types from The Met API
type DepartmentsResp = { departments: { departmentId: number; displayName: string }[] };
type SearchResp = { total: number; objectIDs: number[] | null };
type ObjectResp = {
  objectID: number;
  title: string;
  objectURL?: string;
  primaryImage?: string;
  primaryImageSmall?: string;
  department?: string;
  artistDisplayName?: string;
  culture?: string;
  objectDate?: string;
  medium?: string;
  isPublicDomain?: boolean;
};

// Build the server
const server = new McpServer({ name: "mcp-metmuseum", version: "0.1.0" });

// --- Tools -------------------------------------------------------------------

server.tool(
  "list-departments",
  "List Met Museum departments (id + name).",
  async () => {
    const data = await getJson<DepartmentsResp>(`${BASE}/departments`);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(data.departments, null, 2)
        }
      ]
    };
  }
);

const SearchObjectsArgs = {
  q: z.string().min(1, "q is required"),
  // Optional Met filters
  isHighlight: z.boolean().optional(),
  departmentId: z.number().int().optional(),
  isOnView: z.boolean().optional(),
  artistOrCulture: z.boolean().optional(),
  medium: z.string().optional(),
  hasImages: z.boolean().optional(),
  geoLocation: z.string().optional(),
  dateBegin: z.number().int().optional(),
  dateEnd: z.number().int().optional(),
  // Pagination helper (client-side): trim long lists
  max: z.number().int().min(1).max(50).default(10)
};
const SearchObjectsSchema = z.object(SearchObjectsArgs);
type SearchObjects = z.output<typeof SearchObjectsSchema>;

server.tool(
  "search-objects",
  "Search Met objects. Required: q. Optional filters: isHighlight, departmentId, isOnView, artistOrCulture, medium, hasImages, geoLocation, dateBegin, dateEnd, max.",
  SearchObjectsArgs,
  async (input: SearchObjects) => {
    const params = new URLSearchParams({ q: input.q });
    if (input.isHighlight) params.set("isHighlight", "true");
    if (input.departmentId !== undefined) params.set("departmentId", String(input.departmentId));
    if (input.isOnView) params.set("isOnView", "true");
    if (input.artistOrCulture) params.set("artistOrCulture", "true");
    if (input.medium) params.set("medium", input.medium);
    if (input.hasImages) params.set("hasImages", "true");
    if (input.geoLocation) params.set("geoLocation", input.geoLocation);
    if (input.dateBegin !== undefined) params.set("dateBegin", String(input.dateBegin));
    if (input.dateEnd !== undefined) params.set("dateEnd", String(input.dateEnd));

    const data = await getJson<SearchResp>(`${BASE}/search?${params.toString()}`);
    const ids = (data.objectIDs ?? []).slice(0, input.max);

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              total: data.total,
              returned: ids.length,
              objectIDs: ids
            },
            null,
            2
          )
        }
      ]
    };
  }
);

server.tool(
  "get-object",
  "Fetch full metadata for a single object by objectID.",
  { objectID: z.number().int() },
  async (input: { objectID: number }) => {
    const obj = await getJson<ObjectResp>(`${BASE}/objects/${input.objectID}`);
    return {
      content: [{ type: "text", text: JSON.stringify(obj, null, 2) }]
    };
  }
);

// --- New Tools ---------------------------------------------------------------

// 1) Get a random object, with optional filters
const GetRandomObjectArgs = {
  hasImages: z.boolean().default(true).optional(),
  isHighlight: z.boolean().optional()
};
const GetRandomObjectSchema = z.object(GetRandomObjectArgs);
type GetRandomObject = z.output<typeof GetRandomObjectSchema>;

server.tool(
  "get-random-object",
  "Return a random Met object. Optional: hasImages (default true), isHighlight.",
  GetRandomObjectArgs,
  async (input: GetRandomObject) => {
    const buildParams = (q: string) => {
      const p = new URLSearchParams({ q });
      if (input.hasImages) p.set("hasImages", "true");
      if (input.isHighlight) p.set("isHighlight", "true");
      return p;
    };

    // Try broad query first, then fallback if needed
    let data = await getJson<SearchResp>(`${BASE}/search?${buildParams("*").toString()}`);
    if (!data.objectIDs || data.objectIDs.length === 0) {
      data = await getJson<SearchResp>(`${BASE}/search?${buildParams("a").toString()}`);
    }
    const ids = data.objectIDs ?? [];
    if (ids.length === 0) {
      return { content: [{ type: "text", text: JSON.stringify({ error: "No objects found" }, null, 2) }] };
    }

    const idx = Math.floor(Math.random() * ids.length);
    const id = ids[idx]!;
    const obj = await getJson<ObjectResp>(`${BASE}/objects/${id}`);
    return { content: [{ type: "text", text: JSON.stringify(obj, null, 2) }] };
  }
);

// 2) Get open-access objects (isPublicDomain: true)
const GetOpenAccessArgs = {
  q: z.string().optional(),
  max: z.number().int().min(1).max(50).default(10)
};
const GetOpenAccessSchema = z.object(GetOpenAccessArgs);
type GetOpenAccess = z.output<typeof GetOpenAccessSchema>;

// server.tool(
//   "get-open-access",
//   "Return up to 'max' open-access objects (isPublicDomain=true).",
//   GetOpenAccessArgs,
//   async (input: GetOpenAccess) => {
//     const params = new URLSearchParams({ q: input.q ?? "*" });
//     // Not all filters exist for isPublicDomain on search; filter at object fetch time
//     const search = await getJson<SearchResp>(`${BASE}/search?${params.toString()}`);
//     const ids = search.objectIDs ?? [];
//     const results: Array<Pick<ObjectResp, "objectID" | "title" | "isPublicDomain" | "primaryImageSmall">> = [];

//     for (const id of ids) {
//       if (results.length >= input.max) break;
//       try {
//         const obj = await getJson<ObjectResp>(`${BASE}/objects/${id}`);
//         if (obj.isPublicDomain) {
//           results.push({
//             objectID: obj.objectID,
//             title: obj.title,
//             isPublicDomain: obj.isPublicDomain,
//             primaryImageSmall: obj.primaryImageSmall
//           });
//         }
//       } catch {
//         // ignore individual fetch failures
//       }
//     }

//     return {
//       content: [
//         {
//           type: "text",
//           text: JSON.stringify({ returned: results.length, items: results }, null, 2)
//         }
//       ]
//     };
//   }
// );

// 3) Get the primary image URL for a given object ID
server.tool(
  "get-object-image",
  "Return the primaryImage URL for a given objectID (falls back to primaryImageSmall).",
  { objectID: z.number().int() },
  async (input: { objectID: number }) => {
    const obj = await getJson<ObjectResp>(`${BASE}/objects/${input.objectID}`);
    const url = obj.primaryImage && obj.primaryImage.length > 0 ? obj.primaryImage : obj.primaryImageSmall;
    if (!url) {
      return { content: [{ type: "text", text: JSON.stringify({ error: "No image available" }, null, 2) }] };
    }
    return { content: [{ type: "text", text: url }] };
  }
);

// Start on stdio
await server.connect(new StdioServerTransport());
console.log("mcp-metmuseum server running");
