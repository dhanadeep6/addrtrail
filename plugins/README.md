# AddrTrail community integrations

Browse the [catalog](catalog.json) or open **Operations → Plugin catalog** in the dashboard. The profiles below map existing controller responses. Each runs against a [synthetic fixture](example.json) during the build.

| Profile | Input | Example |
| --- | --- | --- |
| [Wired edge ports](ports.json) | Access port observations | Switch forwarding table |
| [Wireless clients](wireless.json) | Associated stations | Paginated wireless controller |
| [RADIUS sessions](radius.json) | Active login records | Interim accounting feed |

Run the following commands in the root of a verified checkout.

~~~sh
npm run market -- list wireless
npm run market -- install wireless.json
node scripts/plugin.js private/plugins/wireless.json preview plugins/example.json
~~~

Installation creates a local data file and refuses to overwrite existing settings. It never enables polling. Review fields and timestamps against a redacted local fixture before configuring a [collector](../docs/explore.md). To update, compare a new verified release against the installed copy. Submit new profiles and fixture coverage through a [pull request](../CONTRIBUTING.md).

## Experimental network lab

Run **npm run network-lab** for a Windows DHCP and agent simulation with [Meraki-style wireless](meraki-wireless.json) and [UniFi-style wired](unifi-wired.json) fixtures. The adapter receives JSON responses in memory. These mappings are for normalized single-page exports with Unix-second timestamps. The lab assigns the switch VLAN explicitly. Validate field names, pagination, timestamps and VLAN mapping against your own equipment before use. They are not certified live collectors.
