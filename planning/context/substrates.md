# Substrates

## Understanding Substrates

Substrates are the context in which things happen. There are both human and technical substrates. 

**Human Substrates**
In our context, human substrates are people, the jobs they have, the companies they work for and the other companies/people that are connected. You can think of the human substrate as the org carts of all the companies in question. 

**Technology Substrates**
Technology substrates are the software infrastructure and data that support informed collaboration within the human substrate. At its base level, this includes the primary infrastructure hosting platform (e.g. AWS, Google, Microsoft, etc), general business systems like MS365/GoogleWorkspace, and in our case, clinical systems like EHR/OMS systems and clinical partner portals. Past that it includes custom systems we have built or bought and contracted services that support specific workflows.

## Our Human Substrates

Since our primary business activity is delivering hearing healthcare services and related supplies and devices. Our base unit of organization is a **practice**. A practice is a legal entity. Practices have one or more **locations**, either physical or virtual, where they provide services. Sometimes locations are grouped into **regions** for managment purposes, either geographically or based on other distinctions. Within a practice there are multiple roles that must be performed, both clinical and business related.

### Clinical Roles

**Clinical roles** within a practice fall into 2 primary categories, providers and care coordinators. 

- **Providers** are licensed professionals who interact with patients to perform clinical diagnostic and treatment services. 
- **Patient Care Coordinators** are clinical support staff who assist providers with patient interaction, treatment scheduling and operational services related to clinical care. 

### Business Roles

**Business roles** within a practice fall into various categories related to financial management, clinical oversight and operational support.

Examples of **Financial Management** roles might include:
- Billing Analyst
- Controller
- Regional Vice President

Examples of **Clinical Oversight** roles might include:
- Clinical Trainer
- Audiology Director

Examples of **Operational Support** roles might include:
- Human Resources Specialist
- Marketing Lead
- IT Support Analyst
- Legal Counsel
- Inventory Manager
- Facilities Manager

### Business Entities

While practices can be independently owned and operated, they are often aligned with one or more partner or parent organizations who provide decreased costs and better operational support. A aligned organization's connection with a practice can be through ownership or contractual obligation (e.g. franchise arrangement, MSO contract, buying group etc). Typically aligned organizations do not deliver clinical roles for the practice.

## Our Technical Substrates

For an indivual practice, the primary technical substrate is the EHR/OMS system and it's related parts. This system is the primary container for all patient data and is necessay to support longitudinal patient care. It is the center of the clinical world.

### Clinical Systems

Common clincial systems include:

- **EHR/OMS System** - popular vendors include Auditdata, Blueprint, CounselEAR, HearForm, Suno, Sycle and TIMS. Most other clinical systems in use, try to get their data into the EHR.
- **NOAH** - NOAH is the primary interoperability toolset to allow providers to use a wide range of diagnostic and treatment devices. While traditionally local server based, most organizations have moved to NOAH ES, which is a cloud based version. NOAH has the best access to raw clinical data (audiograms, real ear measurements, etc) in a standardized format.
- **Manufacturer Systems** - Hearing aids capture a variety of usage and enviornmental data. HA manufacturers have access to this data and depending on the context, are willing to share it.

### Business Systems

However, EHR/OMS systems provide almost no operational support for business activities. Practices supplement this with additional systems:

- **Identity and Collaboration** - Practices will typically use either Microsoft 365 or Google Workspace to manage user accounts, email, document sharing and messaging.
- **Financial Reporting** - this is usually QuickBooks based or some similar platform preferred by the practice owner or their accountant.
- **Marketing** - practices will outsource this to an agency or use standard providers/systems like WordPress, GoDaddy, Google/Bing/FB ads, etc
- **Partner Portals** - manufacturers, payers and third party networks often have their own web portals that practice clincial and business users are required to use in order to engage with the partner. There is seldom any integration between these portals and the practice's own systems.
- **Custom Applications** - some practices have built specific applications to support their own workflows.
