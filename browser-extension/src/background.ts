import browser from "webextension-polyfill";
import { mutateBadgeMapping, readBadgeMappings } from "./lib/local-store";
import { type BadgeMutation } from "./lib/server";

type BadgeCatalogMessage = {
  type: "linkedin-label:get-badge-catalog";
};

type BadgeMutationMessage = {
  type: "linkedin-label:mutate-badge-mapping";
  mutation: BadgeMutation;
};

function isBadgeCatalogMessage(message: unknown): message is BadgeCatalogMessage {
  return (
    message !== null &&
    typeof message === "object" &&
    "type" in message &&
    message.type === "linkedin-label:get-badge-catalog"
  );
}

function isBadgeMutationMessage(message: unknown): message is BadgeMutationMessage {
  return (
    message !== null &&
    typeof message === "object" &&
    "type" in message &&
    message.type === "linkedin-label:mutate-badge-mapping" &&
    "mutation" in message
  );
}

async function fetchBadgeCatalog() {
  return {
    authorized: true,
    mappings: await readBadgeMappings(),
  };
}

browser.runtime.onMessage.addListener((message) => {
  if (isBadgeCatalogMessage(message)) {
    return fetchBadgeCatalog();
  }

  if (isBadgeMutationMessage(message)) {
    return mutateBadgeMapping(message.mutation).then((payload) => ({
      authorized: true,
      mappings: payload.mappings,
    }));
  }

  return undefined;
});
