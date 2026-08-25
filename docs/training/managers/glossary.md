# Managers glossary

Words you will use when you run people, locations, and performance. Provider and Front office tracks define overlapping product words for the desk, not for admin.

**Clinical provider flag.** Marks a user as clinical staff in a practice. It is independent of Organization admin. Turn it on for people who should get the provider feature defaults. The system will not let you set it on a non-practice org.

**Feature.** A named capability (manage users, clinical review, financial dashboard). Features are granted per organization and role. Being a manager is not a separate “app.” If a menu item is missing, the grant is off.

**Hat / Working as.** One login can belong to more than one organization. The hat you are wearing is the active org. Switch with **Working as** in the account menu. Features follow that hat.

**Location.** A physical clinic site the practice owns. In the Practice shell you manage locations under Organization admin. In a portfolio hat, Locations is an operational view with facilities detail.

**Organization admin.** The flag that makes you a manager in that org. Combined with features, it is what lets you invite users and edit locations. It is not platform-operator access.

**PHI.** Protected health information. Managers who can open Clinical Data Review see patient charts. Training pages and exports you send outside Quiver must not include it.

**Practice vs network.** A practice is one clinic organization (audiology or ENT). A network is a portfolio org that can own or support many practices. The shell and the dashboards change when you switch hats.

**Practice group.** A network flagged as a group of member practices. Unit grants on a group hat can list group units and expand to member locations. Unassigned locations stay out of a units-only grant.

**Unit grant / operating-unit grant.** A row filter on business tools (facilities, user admin, planner actuals, some reporting). **Entire practice** or **entire group** includes future sites. **Selected units** lists specific ones. **None** hides those business screens even if the feature key is on. Clinical review stays practice-wide on purpose.

**User.** A staff login. You invite them to an org, set flags, and (when grants apply) limit which units they see on business screens. Home org is the org they belong to first. Extra memberships are extra hats.

**Value Creation Plan (VCP).** Planning and modeling against billing actuals. On a practice hat you see that practice. On a network hat you see the portfolio plan. This is not the EHR schedule.

**X-Org-Context.** A request some screens make to look at another org you are allowed to see (for example a network user opening a member practice). You do not type this. The app sends it. If you cannot open a practice, you do not have a path in the graph, not a missing bookmark.
