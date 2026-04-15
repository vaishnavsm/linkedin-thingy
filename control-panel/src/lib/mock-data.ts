type Viewer = {
  name?: string | null;
  email: string;
};

export function createMockLeadPayload(viewer: Viewer) {
  const viewerName = viewer.name ?? viewer.email;

  return {
    viewer: viewerName,
    transport: "cookie-or-bearer" as const,
    fetchedAt: new Date().toISOString(),
    leads: [
      {
        id: "lead_01",
        company: "Northwind Labs",
        label: "Warm outbound champion",
        priority: "High priority",
        score: 91,
        rationale: `${viewerName} already has a mutual intro path and a recent product launch to reference.`,
      },
      {
        id: "lead_02",
        company: "Maple Ridge Systems",
        label: "Follow after pricing refresh",
        priority: "Medium priority",
        score: 76,
        rationale: "Procurement timing looks good, but the buying committee is still forming.",
      },
      {
        id: "lead_03",
        company: "Solstice Health",
        label: "Re-engage with case study",
        priority: "Watch list",
        score: 63,
        rationale: "Strong fit, but credibility material is needed before another outbound touch.",
      },
    ],
  };
}
