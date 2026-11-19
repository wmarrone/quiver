# Substrates

**Last reviewed:** 2026-11-18 (America/Chicago) against master `8b8c0b2bb1b7589e14308a450ffb68597ac9bc60`.

**Background.** This page is domain language for the people and systems around a practice. It is not a stack contract. Stack choices are [system architecture](./system-architecture.md). Org rules are [org multi-capacity and lifecycle](../org-multi-capacity-and-lifecycle.md) and [orgTypes.ts](../../packages/types/src/orgTypes.ts).

## Practice orgs and places

Practice orgs are `aud_practice` and `ent_practice`. Each one is an EHR practice instance. A real-world business can be more than one org ([identity and auth operations](../identity-and-auth-operations.md)).

Locations are `physical` or `virtual` ([locationType.ts](../../packages/types/src/locationType.ts)). There is no region entity. Operating units are the non-overlapping partition of a practice's locations ([OperatingUnit.ts](../../apps/api/src/entities/OperatingUnit.ts)). Location tags are overlapping labels ([LocationTag.ts](../../apps/api/src/entities/LocationTag.ts)). How planner reads use those two groupings is [VCP planner data and attribution](../vcp-planner-data-and-attribution.md).

## Role keys

The role keys are `platform_admin`, `platform_user`, `practice_manager`, `practice_provider`, `practice_pcc`, `org_admin`, and `org_user` ([userRoles.ts](../../packages/types/src/userRoles.ts)). Job titles are not keys.

## Alignment

Alignment between orgs is the `portfolio` and `support_service` relationship contexts ([relationshipContexts.ts](../../packages/types/src/relationshipContexts.ts)). A support-service org that is granted clinical access must be a HIPAA BA ([orgs.ts](../../packages/types/src/schemas/orgs.ts)).

## Clinical systems

Org-binding EHR keys are Suno, CounselEAR, Blueprint, and Sycle ([ehrSystems.ts](../../packages/types/src/ehrSystems.ts)). `noah_es` is in that catalog and is not an organization EHR binding. Suno is the active practice-management EHR ([systems registry](../registry/systems.md)). [ADR-0016](../adr/0016-noah-es-primary-clinical-source.md), which would make NOAH ES the primary clinical source, is status Proposed.

## Business systems

The active general ledger is Sage. QuickBooks is registry-comparable, not the active general ledger ([systems registry](../registry/systems.md)).

Google Workspace and Microsoft Entra are identity providers. What Quiver does with them is [identity and auth architecture](../identity-and-auth-architecture.md). This page does not claim that their documents or chat are integrated.

Quiver stores external portal credentials as an IWMS surface ([external credentials](../external-credentials.md)).
