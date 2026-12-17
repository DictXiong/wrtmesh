/* Exercise the actual LuCI Overview loader and wrtmesh views in Chromium.
 * Only the browser shell, system data and RPC transport are fixtures. */
'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.WRTMESH_PLAYWRIGHT || 'playwright');

const luci = process.argv[2];
const installed = process.argv[3];
if (!luci)
	throw new Error('Usage: node tests/test-luci-browser.cjs LUCI_FEED [INSTALLED_ROOT]');

const repo = path.resolve(__dirname, '..');
const themeRoot = process.env.WRTMESH_THEME_ROOT;
const themeCss = process.env.WRTMESH_THEME === 'maofan' ? 'maofan/cascade.css' : 'glass/css/cascade.css';
const themeAvailable = !!themeRoot && fs.existsSync(path.join(themeRoot, themeCss));
if (process.env.WRTMESH_THEME)
	assert(themeAvailable, 'requested theme stylesheet missing: ' + themeCss);
const bootstrapRoot = path.join(luci, 'themes/luci-theme-bootstrap/htdocs/luci-static');
const themeHrefs = themeAvailable ? ['/luci-static/' + themeCss] :
	['cascade.css', 'mobile.css'].filter(name => fs.existsSync(path.join(bootstrapRoot, 'bootstrap', name)))
		.map(name => '/luci-static/bootstrap/' + name);
const screenshotDir = process.env.WRTMESH_SCREENSHOTS;
const screenshotResults = [];

function translations(filename) {
	if (!fs.existsSync(filename))
		return {};
	const entries = {};
	let key = '', value = '', field;
	const finish = () => { if (key && value) entries[key] = value; };
	for (const line of fs.readFileSync(filename, 'utf8').split('\n')) {
		if (line.startsWith('msgid ')) {
			finish(); key = JSON.parse(line.slice(6)); value = ''; field = 'key';
		}
		else if (line.startsWith('msgstr ')) {
			value = JSON.parse(line.slice(7)); field = 'value';
		}
		else if (line.startsWith('"')) {
			if (field === 'key') key += JSON.parse(line);
			if (field === 'value') value += JSON.parse(line);
		}
	}
	finish();
	return entries;
}
const status = 'modules/luci-mod-status/htdocs/luci-static/resources/view/status';
const source = (name, location = name) => fs.readFileSync(installed
	? path.join(installed, 'www/luci-static/resources', location)
	: path.join(repo, 'feed/wrtmesh/files', name), 'utf8');
const scripts = {
	overview: fs.readFileSync(path.join(luci, status, 'index.js'), 'utf8'),
	wifi: fs.readFileSync(path.join(luci, status, 'include/60_wifi.js'), 'utf8'),
	include: source('65_wrtmesh.js', 'view/status/include/65_wrtmesh.js'),
	mesh: source('wrtmesh.js'),
	management: source('wrtmesh-view.js', 'view/network/wrtmesh.js')
};
const stylesheet = source('wrtmesh.css');
// Use LuCI's resource URL builder verbatim; concatenation hides rejected parts.
const luciCore = fs.readFileSync(path.join(luci, 'modules/luci-base/htdocs/luci-static/resources/luci.js'), 'utf8');
const pathMethod = luciCore.match(/\bpath\(prefix\s*=\s*''\s*,\s*parts\)\s*\{[\s\S]*?\},/);
const resourceMethod = luciCore.match(/\bresource\(\)\s*\{[\s\S]*?\}/);
const urlMethod = luciCore.match(/\burl\(\)\s*\{[\s\S]*?\}/);
assert(pathMethod && resourceMethod && urlMethod, 'provide the real LuCI path/resource methods');
scripts.resourceMethods = pathMethod[0].slice(0, -1) + ',' + resourceMethod[0] + ',' + urlMethod[0];
assert(!scripts.wifi.includes('wrtmesh'), 'provide the unpatched LuCI source');
if (process.env.WRTMESH_LEGACY_WIFI)
	scripts.legacyWifi = fs.readFileSync(process.env.WRTMESH_LEGACY_WIFI, 'utf8');

const station = (n, values) => ({
	mac: '02:00:00:00:02:' + n, iface: 'ap-mld0', ssid: 'Example', signal: -55,
	rx: 17200000, tx: 96070000, ...values
});
const mld = '02:00:00:00:03:10';
const mobileClient = station('10', {
	mac: mld, mld, ap_mld: '02:00:00:00:04:10', ipv4: '192.168.50.42',
	links: [
		{ id: 0, mac: '02:00:00:00:02:11', bssid: '02:00:00:00:04:11', freq: 5180, channel: 36, signal: -55,
			rx: 17200000, tx: 96070000 },
		{ id: 1, mac: '02:00:00:00:02:12', bssid: '02:00:00:00:04:12', freq: 6115, channel: 33 }
	]
});
const gateway = { address: '192.168.50.1', bridge: 'br-lan', port: 'wan', medium: 'ethernet' };
const local = { name: 'Local AP', bridge_mac: '02:00:00:00:00:02', gateway, stations: [station('20')] };
const peer = (n, name, status, stations, age = 0) => ({
	bridge_mac: '02:00:00:00:00:' + n, address: '192.168.50.' + n, name, status,
	online: status === 'fresh', age, updated_at: age == null ? null : 1762900000 - age, profiles: {}, ssids: [],
	data: status === 'fresh' ? { name, gateway, stations } : null
});
const mesh = peers => ({ address: '192.168.50.2', local, local_age: 0, peers, profiles: [] });
const configuration = {
	profiles: [],
	ssids: [
		{ section: 'ssid_main', ssid: 'Local Wi-Fi', iface: 'ap-mld0', mlo: true,
			max_links: 3, available: true, supported: true },
		{ section: 'ssid_iot', ssid: 'Local IoT', iface: 'ap-iot', mlo: false,
			max_links: 1, available: true, supported: true }
	],
	networks: [
		{ section: 'ssid_main', ssid: 'Local Wi-Fi', iface: 'ap-mld0', mlo: true, max_links: 3, available: true, supported: true, enabled: false, interval: 30, ttl: 180 },
		{ section: 'ssid_iot', ssid: 'Local IoT', iface: 'ap-iot', mlo: false, max_links: 1, available: true, supported: true, enabled: false, interval: 30, ttl: 180 }
	],
	limits: { profiles: 17, interval: { min: 30, max: 300, default: 30 },
		ttl: { min: 180, max: 1800, default: 180 } }
};
const peers = [
	peer('11', 'Office', 'fresh', [mobileClient, station('21')], 2),
	peer('12', 'Upstairs', 'fresh', [station('12', { mac: mld, mld })], 30),
	peer('13', 'Kitchen', 'fresh', []),
	peer('14', 'Stale AP', 'stale', [], 96),
	peer('15', 'Offline AP', 'unreachable', [], null),
	peer('16', 'Denied AP', 'forbidden', [], null),
	peer('17', 'Busy AP', 'unavailable', [], null),
	peer('18', 'New AP', 'unknown', [], null)
];

async function harness(browser, { installed = true, data, writable = false, readable = true, mobile = false,
	legacyWifi = false, config = configuration, configReadable = true, width = mobile ? 390 : 1300,
	language = 'en' }) {
	const page = await browser.newPage({ viewport: { width, height: 940 }, screen: { width, height: 940 }, deviceScaleFactor: 1 });
	const errors = [];
	page.on('pageerror', error => errors.push(error.message));
	page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
	await page.route('**/*', route => {
		const url = new URL(route.request().url());
		if (url.hostname !== 'wrtmesh.test')
			return route.abort();
		if (url.pathname === '/')
			return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="' + language +
				'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
				themeHrefs.map(href => '<link rel="stylesheet" href="' + href + '">').join('') +
				'</head><body><div id="bg-wrap"></div><div id="content-wrap"><div id="content">' +
				'<main id="maincontent"></main></div></div></body></html>' });
		if (url.pathname === '/luci-static/resources/wrtmesh.css')
			return route.fulfill({ contentType: 'text/css', body: stylesheet });
		if (url.pathname === '/favicon.ico')
			return route.fulfill({ status: 204, body: '' });
		if (url.pathname.startsWith('/luci-static/')) {
			for (const staticRoot of [themeRoot, bootstrapRoot, path.join(luci, 'modules/luci-base/htdocs/luci-static')].filter(Boolean)) {
				const file = path.resolve(staticRoot, url.pathname.slice('/luci-static/'.length));
				if (file.startsWith(path.resolve(staticRoot) + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile())
					return route.fulfill({ path: file });
			}
		}
		return route.fulfill({ status: 404, body: '' });
	});
	await page.goto('http://wrtmesh.test/');
	await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
	await page.evaluate(async ({ scripts, installed, data, writable, readable, legacyWifi, config, configReadable, messages }) => {
		window._ = text => messages[text] || text;
		String.prototype.format = function (...values) {
			return this.replace(/%([sdh]|\.(\d+)f)/g, (_, kind, decimals) => {
				const value = values.shift();
				if (decimals != null)
					return Number(value).toFixed(Number(decimals));
				if (kind === 'd')
					return String(Math.trunc(value));
				return String(value);
			});
		};
		window.E = (tag, attrs, children) => {
			const node = Array.isArray(tag) ? document.createDocumentFragment() : document.createElement(tag);
			if (Array.isArray(tag))
				children = tag;
			else if (attrs instanceof Node || typeof attrs === 'string' || Array.isArray(attrs))
				[attrs, children] = [null, attrs];
			for (const [key, value] of Object.entries(attrs || {})) {
				if (typeof value === 'function')
					node.addEventListener(key, value);
				else if (value != null)
					node.setAttribute(key, value);
			}
			const append = child => {
				if (Array.isArray(child))
					child.forEach(append);
				else if (child != null)
					node.append(child instanceof Node ? child : String(child));
			};
			append(children);
			return node;
		};
		window.cbi_update_table = (table, rows, placeholder) => {
			for (const row of rows)
				table.append(E('tr', { class: 'tr cbi-section-table-row' }, row.map(cell => E('td', { class: 'td' }, cell))));
			if (!rows.length && placeholder)
				table.append(E('tr', { class: 'tr placeholder' }, E('td', { class: 'td' }, placeholder)));
		};
		window.baseclass = window.view = { extend: implementation => implementation };
		window.dom = { content: (node, content) => node.replaceChildren(content) };
		window.ui = { createHandlerFn: (ctx, fn, ...args) =>
			(typeof fn === 'string' ? ctx[fn] : fn).bind(ctx, ...args),
			showModal: (title, contents) => {
				const dialog = E('section', { role: 'dialog', 'aria-label': title }, [
					E('h2', {}, title), ...contents
				]);
				document.querySelector('[role="dialog"]')?.remove();
				document.body.append(dialog);
				return dialog;
			},
			hideModal: () => document.querySelector('[role="dialog"]')?.remove(),
			addNotification: (_, content) => document.body.append(E('div', { role: 'alert' }, content))
		};
		window.uci = { get: () => null, load: async () => ({}) };
		window.firewall = { getZones: async () => [] };
		window.poll = { add: fn => { window.pollOverview = fn; } };
		window.mock = { data, configuration: config, calls: 0, configCalls: 0, operations: [], now: Date.now() };
		Date.now = () => window.mock.now;
		window.rpc = { declare: ({ object, method, expect }) => async (...args) => {
			if (object === 'wrtmesh' && method === 'status') {
				window.mock.calls++;
				if (window.mock.data === null)
					throw new Error('RPC unavailable');
				return window.mock.data;
			}
			if (object === 'wrtmesh' && method === 'configuration') {
				window.mock.configCalls++;
				return window.mock.configuration;
			}
			if (object === 'wrtmesh' && method === 'transport_save') {
				window.mock.operations.push({ method, args });
				window.mock.configuration.force_https = args[0];
				return { saved: true };
			}
			if (object === 'wrtmesh' && method === 'network_save') {
				window.mock.operations.push({ method, args });
				const [section, enabled, interval, ttl] = args;
				const value = window.mock.configuration.networks.find(choice => choice.section === section);
				Object.assign(value, { enabled, interval, ttl });
				return window.mock.networkReloadFail ? { saved: true, error: 'service_reload_failed' } : { saved: true };
			}
			if (object === 'wrtmesh' && method === 'peer_save') {
				window.mock.operations.push({ method, args });
				const [address, bridge_mac, name, ssids] = args;
				const peer = window.mock.data.peers.find(peer => peer.bridge_mac === bridge_mac);
				Object.assign(peer, { address, name, ssids });
				peer.roaming = ssids.map(ssid => ({ ssid, state: 'pending', age: 0,
					local_applied: false }));
				for (const network of window.mock.configuration.networks)
					if (ssids.includes(network.ssid))
						network.enabled = true;
				return window.mock.networkReloadFail ? { saved: true, error: 'service_reload_failed' } : { saved: true };
			}
			if (object === 'session' && method === 'access') {
				const access = args.includes('peer_save') || args.includes('network_save') || args.includes('transport_save') ? writable :
					args.includes('status') ? readable : args.includes('configuration') ? configReadable : true;
				return expect?.access !== undefined ? access : { access };
			}
			throw new Error('Unexpected RPC ' + object + '.' + method);
		} };
		const hosts = {
			getHostnameByMACAddr: mac => mac.endsWith(':10') ? 'Example client' : mac.endsWith(':BB') ? '笔记本 <b>' : null,
			getVendorByMACAddr: mac => mac.endsWith(':AA') || mac.endsWith(':AB') ? 'Vendor' : null,
			getIPAddrByMACAddr: mac => mac.toLowerCase().endsWith(':33') ? '192.168.50.153' : null,
			getIP6AddrByMACAddr: mac => mac.toLowerCase().endsWith(':34') ? 'fd00::34' : null
		};
		const radio = { getName: () => 'radio0', getI18n: () => 'Test radio', isUp: () => true };
		const net = {
			sid: 'default_radio0', getAssocList: async () => [{
				mac: '02:00:00:00:02:20', signal: -46, noise: -96, rx: { rate: 520000, mhz: 80 },
				tx: { rate: 480000, mhz: 80 }
			}],
			getBSSID: () => '02:00:00:00:01:01', getChannel: () => 36, isDisabled: () => false,
			getSignalPercent: () => 80, getSignal: () => -46, getActiveSSID: () => 'Local Wi-Fi',
			getActiveMode: () => 'Master', getActiveBSSID: () => '02:00:00:00:01:01',
			getActiveEncryption: () => 'WPA2', getCountryCode: () => 'US', getFrequency: () => 5.18,
			getBitRate: () => 600, getNoise: () => -96, getTXPower: () => 20,
			getWifiDeviceName: () => 'radio0', getI18n: () => 'Local Wi-Fi', getIfname: () => 'ap0',
			getShortName: () => 'Local Wi-Fi', isClientDisconnectSupported: () => false
		};
		window.network = {
			flushCache: async () => {}, getHostHints: async () => hosts,
			getWifiDevices: async () => [radio], getWifiNetworks: async () => [net]
		};
		window.fs = { list: async () => ['60_wifi.js', ...(installed ? ['65_wrtmesh.js'] : [])]
			.map(name => ({ name, type: 'file' })) };
		const modules = {};
		window.L = {
			bind: (fn, self, ...args) => fn.bind(self, ...args),
			...new Function('env', 'return ({' + scripts.resourceMethods + '});')({ resource: '/luci-static/resources', scriptname: '/cgi-bin/luci' }),
			require: async name => {
				if (!Object.hasOwn(modules, name))
					throw new Error('Unexpected module ' + name);
				return modules[name];
			},
			resolveDefault: (promise, fallback) => Promise.resolve(promise).catch(() => fallback),
			hasSystemFeature: () => false, toArray: value => value == null ? [] : [value],
			itemlist: (node, items, separators) => {
				const children = [];
				if (!Array.isArray(separators))
					separators = [separators ?? E('br')];
				for (let i = 0; i < items.length; i += 2) {
					if (items[i + 1] == null)
						continue;
					children.push(E('span', { class: 'nowrap' }, [
						items[i] ? E('strong', {}, items[i] + ': ') : '', items[i + 1]
					]));
					if (i + 2 < items.length) {
						const separator = separators[(i / 2) % separators.length];
						children.push(separator instanceof Node ? separator.cloneNode(true) : separator);
					}
				}
				node.replaceChildren(...children);
				return node;
			}
		};
		window.renderBadge = (icon, label, ...items) => L.itemlist(E('span'), items);
		window.wrtmesh = modules.wrtmesh = new Function(scripts.mesh)();
		modules['view.status.include.60_wifi'] = new Function(legacyWifi ? scripts.legacyWifi : scripts.wifi)();
		if (installed)
			modules['view.status.include.65_wrtmesh'] = new Function(scripts.include)();
		const overview = new Function(scripts.overview)();
		document.querySelector('main').append(await overview.render(await overview.load()));
		window.settleLayout = async () => {
			await Promise.all([...document.querySelectorAll('link[rel="stylesheet"]')].map(link => link.sheet ? null :
				new Promise(resolve => {
					link.addEventListener('load', resolve, { once: true });
					link.addEventListener('error', resolve, { once: true });
				})));
			await document.fonts.ready;
			await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		};
		window.renderManagement = async () => {
			const management = new Function(scripts.management)();
			document.querySelector('main').replaceChildren(management.render(await management.load()));
			await settleLayout();
		};
		await settleLayout();
	}, { scripts, installed, data, writable, readable, legacyWifi, config, configReadable,
		messages: language === 'zh-Hans' ? {
			...translations(path.join(repo, 'feed/wrtmesh/po/zh_Hans/wrtmesh.po')),
			'Wireless': '无线', 'Associated Stations': '已连接客户端', 'Hide': '隐藏', 'Show': '显示'
		} : {} });
	await page.waitForLoadState('networkidle');
	return { page, errors };
}

async function assertFits(page, label) {
	const metrics = await page.evaluate(() => ({
		viewport: document.documentElement.clientWidth,
		page: document.documentElement.scrollWidth,
		body: document.body.scrollWidth,
		overflowElements: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 ?
			[...document.body.querySelectorAll('*')].filter(node => {
				const rect = node.getBoundingClientRect();
				return node.scrollWidth > node.clientWidth + 1 || (!node.children.length && rect.right > document.documentElement.clientWidth + 1);
			}).slice(0, 16).map(node => ({ tag: node.tagName, id: node.id, class: node.className,
				width: node.clientWidth, scroll: node.scrollWidth, text: node.textContent.slice(0, 80) })) : [],
		tables: [...document.querySelectorAll('.wrtmesh-client-table')].map(table => {
			const rect = table.getBoundingClientRect();
			return { left: rect.left, right: rect.right, width: rect.width, scroll: table.scrollWidth,
				overflowCells: [...table.querySelectorAll('td,th')].filter(cell => cell.scrollWidth > cell.clientWidth + 1)
					.map(cell => ({ column: cell.className, width: cell.clientWidth, scroll: cell.scrollWidth,
						text: cell.textContent })) };
		})
	}));
	if (screenshotDir && metrics.tables.some(table => table.left < -1 || table.right > metrics.viewport + 1 ||
		table.scroll > table.width + 1 ||
		table.overflowCells.some(cell => cell.column !== 'th'))) {
		fs.mkdirSync(screenshotDir, { recursive: true });
		await page.locator('.wrtmesh-client-table').first().screenshot({
			path: path.join(screenshotDir, 'overflow-' + label.replace(/[^a-zA-Z0-9]/g, '-') + '.png')
		});
	}
	assert(metrics.page <= metrics.viewport + 1, label + ': document has no horizontal overflow: ' + JSON.stringify(metrics));
	assert(metrics.body <= metrics.viewport + 1, label + ': body has no horizontal overflow: ' + JSON.stringify(metrics));
	for (const table of metrics.tables) {
		assert(table.left >= -1 && table.right <= metrics.viewport + 1,
			label + ': client table stays within viewport: ' + JSON.stringify(metrics));
		assert(table.scroll <= table.width + 1, label + ': client table needs no horizontal scrolling: ' + JSON.stringify(metrics));
		assert.equal(table.overflowCells.filter(cell => cell.column !== 'th').length, 0,
			label + ': client cell content stays within its column: ' + JSON.stringify(table.overflowCells));
	}
}

async function assertFlatClients(page) {
	if (await page.locator('.wrtmesh-diagram').count())
		await page.locator('.wrtmesh-map').first().waitFor();
	for (const link of await page.locator('main link[rel="stylesheet"]').all()) {
		const style = await link.evaluate(node => ({ href: node.href,
			rules: node.sheet?.cssRules.length || 0 }));
		assert.equal(new URL(style.href).pathname, '/luci-static/resources/wrtmesh.css',
			'the component requests its CSS file rather than a resource directory');
		assert(style.rules > 0, 'component CSS loaded through its own link');
	}
	for (const node of await page.locator('.wrtmesh-map .wrtmesh-node').all()) {
		assert.notEqual(await node.evaluate(element => getComputedStyle(element).stroke), 'none',
			'topology styles apply to the rendered SVG');
	}
	for (const label of await page.locator('.wrtmesh-map .wrtmesh-node-label').all()) {
		assert(await label.evaluate(node => node.ownerSVGElement.getScreenCTM().a * parseFloat(getComputedStyle(node).fontSize) >= 12),
			'narrow topology retains readable text');
	}
	for (const diagram of await page.locator('.wrtmesh-diagram').all())
		assert(await diagram.evaluate(node => node.scrollWidth <= node.clientWidth + 1),
			'topology fits its container without horizontal scrolling');
	assert.equal(await page.locator('.wrtmesh-client-table details, .wrtmesh-client-table summary').count(), 0,
		'client identity and diagnostics are visible without per-client disclosure');
	assert.equal(await page.locator('details.wrtmesh-client-details').count(), 0, 'old client disclosure triangles are gone');
}

const presentationPeers = [peer('11', '书房 AP', 'fresh', [
	station('31', { name: '示例笔记本', ipv4: '192.168.50.51', iface: 'ap-office',
		traffic: { down: 125000000, up: 8125000, seconds: 30 },
		freq: 5180, channel: 36, bssid: '02:00:00:00:04:31' }),
	{ ...mobileClient, name: '示例手机' },
	station('40', { iface: 'ap-iot', ssid: 'Example IoT', freq: 2437, channel: 6,
		bssid: '02:00:00:00:04:40', signal: -68, rx: 6500000, tx: 7200000 }),
	station('41', { ipv6: 'fd42:1234:5678:9abc:1111:2222:3333:4444', iface: 'ap-office',
		signal: -83, tx: 0, rx: 6500000,
		freq: 5180, bssid: '02:00:00:00:04:41' }),
	station('42', { name: '示例 MLD 终端', mac: '02:00:00:00:03:42', mld: '02:00:00:00:03:42',
		signal: null, rx: null, tx: null })
], 2)];

async function presentationAcceptance(browser) {
	for (const width of [320, 390, 640, 768, 1024, 1300, 1600]) {
		const { page, errors } = await harness(browser, { data: mesh(presentationPeers), width });
		const overviewTable = page.locator('.wrtmesh-overview .wrtmesh-client-table');
		assert.equal(await overviewTable.locator('thead th').count(), 6, 'Overview includes measured traffic');
		const traffic = overviewTable.locator('[data-client]').filter({ hasText: '示例笔记本' }).locator('.wrtmesh-client-traffic-cell');
		assert.match(await traffic.locator('[data-direction="down"]').textContent(), /1\.00\sGbps/);
		assert.match(await traffic.locator('[data-direction="up"]').textContent(), /65\.0\sMbps/);
		assert.match(await traffic.locator('[data-direction="up"]').getAttribute('title'), /30/);
		assert.equal(await overviewTable.locator('[data-client]').count(), 5, 'Overview keeps each reported remote client');
		const weak = overviewTable.locator('[data-client]').filter({ hasText: 'fd42:' });
		assert.equal(await weak.locator('.wrtmesh-bars .is-on').count(), 1);
		assert.match(await weak.locator('[data-direction="down"]').textContent(), /—$/);
		assert.match(await weak.locator('[data-direction="up"]').textContent(), /65\.0\sMbps/);
		const missing = overviewTable.locator('[data-client]').filter({ hasText: '示例 MLD 终端' });
		assert.equal(await missing.locator('.wrtmesh-client-signal-cell').innerText(), '—');
		assert.equal(await missing.locator('.wrtmesh-client-rates-cell').innerText(), '—');
		assert.equal(await overviewTable.locator('.wrtmesh-client-link-row').count(), 0);
		assert.equal(await page.locator('#wifi_assoclist_table').getByText('02:00:00:00:02:20').count(), 1,
			'native local Wi-Fi station remains in the stock include');
		assert.equal(await overviewTable.getByText('02:00:00:00:02:20', { exact: true }).count(), 0,
			'local native Wi-Fi client is not duplicated in Overview');
		await assertFlatClients(page);
		await assertFits(page, 'Overview ' + width);
		await page.evaluate(() => renderManagement());
		const table = page.locator('.wrtmesh-client-table');
		assert.equal(await table.locator('thead th').count(), 6, 'Mesh includes the same traffic column');
		assert.equal(await table.locator('[data-client]').count(), 6, 'Mesh retains local and all remote observations');
		assert.equal(await table.locator('tbody[data-client] > tr').count(), 6, 'each client has one outer table row');
		assert.equal(await table.locator('[rowspan], table, .wrtmesh-client-link-row, .wrtmesh-observation').count(), 0,
			'clients have no link subrows, diagnostic grids or nested tables');
		assert.match(await table.textContent(), /ap-mld0/, 'the reported MLO client interface stays visible');
		assert.match(await table.textContent(), /ap-iot/, 'the reported single-link client interface stays visible');
		assert.doesNotMatch(await table.textContent(), /02:00:00:00:04:|AP MLD address|Channel |MHz|Link [01]/,
			'AP radio properties and link details do not repeat in client rows');
		assert.match(await table.textContent(), /fd42:1234:5678:9abc:1111:2222:3333:4444/,
			'long IPv6 remains inspectable');
		await assertFlatClients(page);
		assert.equal(await page.getByRole('img', { name: 'Mesh topology' }).count(), 1, 'Mesh topology remains available');
		await assertFits(page, 'Mesh ' + width);
		assert.deepEqual(errors, [], 'no browser or console errors at width ' + width);
		await page.close();
	}
	for (const width of [320, 390]) {
		const data = { ...mesh([]), local: { ...local, stations: [] } };
		const { page, errors } = await harness(browser, { data, width });
		assert.equal(await page.locator('.wrtmesh-overview .wrtmesh-client-table').count(), 0,
			'empty Overview keeps its no-peers state without an empty client table');
		await page.evaluate(() => renderManagement());
		const table = page.locator('.wrtmesh-client-table');
		assert.equal(await table.locator('[data-client]').count(), 0);
		assert.equal(await table.getByText('No associated stations reported.', { exact: true }).count(), 1);
		await assertFlatClients(page);
		await assertFits(page, 'Empty Mesh ' + width);
		assert.deepEqual(errors, []);
		await page.close();
	}
}

async function capturePresentation(browser) {
	if (!screenshotDir)
		return;
	assert(themeAvailable, 'screenshots require the actual theme static root');
	for (const [name, location, contents] of [
		['wrtmesh.js', 'wrtmesh.js', scripts.mesh],
		['wrtmesh-view.js', 'view/network/wrtmesh.js', scripts.management],
		['65_wrtmesh.js', 'view/status/include/65_wrtmesh.js', scripts.include],
		['wrtmesh.css', 'wrtmesh.css', stylesheet]
	])
		assert.equal(source(name, location), contents, name + ' changed during the browser run; rerun before screenshots');
	fs.mkdirSync(screenshotDir, { recursive: true });
	for (const width of [1300, 390]) {
		const viewport = width === 390 ? 'mobile' : 'desktop';
		const { page, errors } = await harness(browser, {
			data: mesh(presentationPeers), width, language: 'zh-Hans'
		});
		await assertFits(page, 'Chinese Overview screenshot ' + width);
		const overviewFile = 'overview-' + viewport + '.png';
		await page.locator('.wrtmesh-overview').screenshot({ path: path.join(screenshotDir, overviewFile), animations: 'disabled' });
		await page.evaluate(() => renderManagement());
		await assertFits(page, 'Chinese Mesh screenshot ' + width);
		const section = page.locator('section').filter({ has: page.locator('.wrtmesh-client-table') });
		const meshFile = 'mesh-' + viewport + '.png';
		await section.screenshot({ path: path.join(screenshotDir, meshFile), animations: 'disabled' });
		assert.deepEqual(errors, []);
		screenshotResults.push({ width, overview: overviewFile, mesh: meshFile });
		await page.close();
	}
	fs.writeFileSync(path.join(screenshotDir, 'browser-evidence.json'), JSON.stringify({
		source: 'actual LuCI status loader, stock Wi-Fi include and current wrtmesh frontend; synthetic RPC fixtures',
		theme: path.join(themeRoot, themeCss),
		acceptance: {
			browser: browser.version(), widths: [320, 390, 640, 768, 1024, 1300, 1600],
			emptyMeshWidths: [320, 390],
			pageErrors: 0, consoleErrors: 0, nativeWifiDomUnchanged: true,
			explicitMloLinkRows: 2, missingLinkMeasurements: 'signal, AP RX and AP TX remain em dashes',
			visualAnimations: 'disabled; linked stylesheets, fonts and layout frames settled before measurement'
		},
		sha256: Object.fromEntries(Object.entries({
			'wrtmesh.js': scripts.mesh, 'wrtmesh-view.js': scripts.management,
			'65_wrtmesh.js': scripts.include, 'wrtmesh.css': stylesheet,
			'zh_Hans/wrtmesh.po': fs.readFileSync(path.join(repo, 'feed/wrtmesh/po/zh_Hans/wrtmesh.po')),
			'tests/test-luci-browser.cjs': fs.readFileSync(__filename),
			[themeCss]: fs.readFileSync(path.join(themeRoot, themeCss))
		}).map(([name, contents]) => [name, crypto.createHash('sha256').update(contents).digest('hex')])),
		screenshots: screenshotResults
	}, null, 2) + '\n');
}

(async () => {
	const browser = await chromium.launch({
		executablePath: process.env.WRTMESH_CHROMIUM,
		args: ['--no-sandbox', '--disable-dev-shm-usage']
	});
	try {
		let stockWifi;
		for (const installed of [false, true]) {
			const { page, errors } = await harness(browser, { installed, data: mesh([]) });
			assert.equal(await page.locator('#wifi_assoclist_table').getByText('02:00:00:00:02:20').count(), 1);
			assert.equal(await page.locator('.wrtmesh-overview').count(), installed ? 1 : 0);
			assert.equal(await page.locator('.wrtmesh-client-group').count(), 0);
			assert.equal(await page.evaluate(() => mock.calls), installed ? 1 : 0);
			const nativeWifi = await page.locator('#wifi_assoclist_table').evaluate(node => node.outerHTML);
			if (installed)
				assert.equal(nativeWifi, stockWifi, 'installing wrtmesh leaves the native Wi-Fi association table unchanged');
			else
				stockWifi = nativeWifi;
			assert.deepEqual(errors, []);
			await page.close();
		}
		const { page, errors } = await harness(browser, { data: mesh(peers), mobile: true });
		for (const state of ['fresh', 'empty', 'stale', 'unreachable', 'forbidden', 'unavailable', 'unknown', 'overlap'])
			assert(await page.locator('.wrtmesh-client-state[data-state="' + state + '"]').count(), state);
		assert.equal(await page.locator('.wrtmesh-overview .wrtmesh-client-table').count(), 1,
			'Overview uses one flat client table across peer groups');
		assert.equal(await page.locator('.wrtmesh-client-table [data-client]').count(), 2);
		assert.equal(await page.locator('.wrtmesh-client-state[data-state="stale"] time').count(), 1);
		await assertFlatClients(page);
		const stationRow = page.locator('.wrtmesh-overview .wrtmesh-client-summary').first();
		assert.match(await stationRow.locator('.wrtmesh-rate[data-direction="down"]').textContent(), /960\.7\sMbps/);
		assert.match(await stationRow.locator('.wrtmesh-rate[data-direction="up"]').textContent(), /172\.0\sMbps/);
		assert.match(await stationRow.locator('.wrtmesh-signal').textContent(), /-55\sdBm/);
		assert.equal(await stationRow.locator('.wrtmesh-bars .is-on').count(), 4);
		assert.equal(await page.locator('.wrtmesh-overview .wrtmesh-client-link-row').count(), 0,
			'Overview clients remain compact');
		await page.evaluate(() => pollOverview());
		assert.equal(await page.evaluate(() => mock.calls), 1, 'Overview uses the common RPC cache');
		await assertFlatClients(page);
		assert.equal(await page.locator('.wrtmesh-client-table [data-client]').count(), 2, 'polling preserves compact client rows');
		await page.evaluate(() => { mock.now += 16000; return pollOverview(); });
		assert.equal(await page.evaluate(() => mock.calls), 2, 'Overview reloads after the cache window');
		await page.evaluate(() => renderManagement());
		assert.equal(await page.evaluate(() => mock.calls), 2, 'Mesh view reuses cached data');
		assert.equal(await page.locator('.wrtmesh-client-table [data-client]').count(), 4,
			'Mesh keeps distinct node observations of the same MLD instead of merging them');
		await page.locator('.wrtmesh-map').waitFor();
		assert.equal(await page.getByRole('img', { name: 'Mesh topology' }).count(), 1);
		assert.equal(await page.getByRole('heading', { name: 'Associated Stations' }).count(), 1);
		assert.equal(await page.getByRole('heading', { name: 'Local wireless networks', exact: true }).count(), 1);
		assert.equal(await page.getByRole('button', { name: 'Add local roaming profile', exact: true }).count(), 0);
		await assertFlatClients(page);
		await page.evaluate(() => pollOverview());
		assert.equal(await page.evaluate(() => mock.configCalls), 1, 'routine polling does not repeat wireless configuration discovery');
		assert.deepEqual(errors, []);
		await page.close();

		for (const readable of [false, true]) {
			const { page, errors } = await harness(browser, { data: null, readable });
			const state = readable ? 'unavailable' : 'forbidden';
			assert(await page.locator('.wrtmesh-client-state[data-state="' + state + '"]').count(), state);
			assert.equal(await page.locator('#wifi_assoclist_table').count(), 1);
			assert.deepEqual(errors, []);
			await page.close();
		}
		for (const configReadable of [false, true]) {
			const { page, errors } = await harness(browser, { data: mesh([]), config: null, configReadable });
			await page.evaluate(() => renderManagement());
			const profiles = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Local wireless networks', exact: true }) });
			assert.equal(await profiles.locator('[data-state="' + (configReadable ? 'unavailable' : 'forbidden') + '"]').count(), 1);
			assert.equal(await profiles.getByRole('button', { name: 'Recheck readiness', exact: true }).count(), 1);
			await page.evaluate(() => pollOverview());
			assert.equal(await page.evaluate(() => mock.configCalls), 1, 'read failure is not repeatedly polled');
			assert.deepEqual(errors, []);
			await page.close();
		}
		{
			const { page, errors } = await harness(browser, { data: mesh([peer('11', 'Office', 'fresh', [])]), writable: true });
			await page.evaluate(() => { mock.configuration.force_https = false; });
			await page.evaluate(() => renderManagement());
			const transport = page.getByRole('checkbox', { name: 'Force HTTPS for Mesh peers' });
			await transport.check();
			await page.waitForFunction(() => mock.configuration.force_https === true && mock.configCalls === 2);
			await transport.uncheck();
			await page.waitForFunction(() => mock.configuration.force_https === false && mock.configCalls === 3);
			assert.deepEqual(await page.evaluate(() => mock.operations.splice(0)), [
				{ method: 'transport_save', args: [true] },
				{ method: 'transport_save', args: [false] }
			]);
			const networks = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Local wireless networks', exact: true }) });
			assert.equal(await networks.getByText('Local Wi-Fi', { exact: true }).count(), 1);
			assert.equal(await page.getByText('No SSIDs selected for roaming assistance.', { exact: true }).count(), 1);
			assert.equal(await page.evaluate(() => mock.configCalls), 3);
			const peersSection = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Mesh peers', exact: true }) });
			await peersSection.getByRole('button', { name: 'Edit', exact: true }).click();
			let dialog = page.getByRole('dialog');
			assert.equal(await dialog.getByLabel('Stable profile ID', { exact: true }).count(), 0);
			assert.equal(await dialog.getByLabel(/BSSID/).count(), 0);
			assert.equal(await dialog.locator('input[type="text"]').count(), 3);
			assert.equal(await dialog.getByLabel('Allow roaming for Local Wi-Fi', { exact: true }).isChecked(), false);
			await dialog.getByLabel('Allow roaming for Local Wi-Fi', { exact: true }).check();
			await dialog.getByRole('button', { name: 'Save peer', exact: true }).click();
			await page.getByRole('dialog').waitFor({ state: 'detached' });
			assert.deepEqual(await page.evaluate(() => mock.operations), [{
				method: 'peer_save', args: ['192.168.50.11', '02:00:00:00:00:11', 'Office', ['Local Wi-Fi']]
			}], 'peer SSID selection is one authenticated operation without profile IDs or BSSIDs');
			const network = networks.locator('.wrtmesh-local-network').filter({ hasText: 'Local Wi-Fi' });
			assert.match(await network.textContent(), /Enabled/);
			assert.equal(await page.locator('.wrtmesh-roaming-state[data-state="pending"]').count(), 1);
			assert.equal(await page.getByText('Roaming enabled', { exact: true }).count(), 0,
				'saving a selected SSID does not claim an applied report');
			await network.getByRole('button', { name: 'Worker settings', exact: true }).click();
			dialog = page.getByRole('dialog');
			assert.equal(await dialog.locator('details').evaluate(node => node.open), false, 'timing defaults stay collapsed');
			assert.equal(await dialog.getByLabel('Stable profile ID', { exact: true }).count(), 0);
			await dialog.getByText('Advanced settings', { exact: true }).click();
			await dialog.getByLabel('Check interval (seconds)', { exact: true }).fill('120');
			await dialog.getByLabel('Neighbor report expiry (seconds)', { exact: true }).fill('180');
			const before = await page.evaluate(() => mock.operations.length);
			await dialog.getByRole('button', { name: 'Save network settings', exact: true }).click();
			assert.equal(await page.evaluate(() => mock.operations.length), before, 'invalid expiry is rejected before RPC');
			await page.getByRole('alert').filter({ hasText: 'Expiry must be at least three times' }).waitFor();
			await dialog.getByLabel('Neighbor report expiry (seconds)', { exact: true }).fill('600');
			await page.evaluate(() => { mock.networkReloadFail = true; });
			await dialog.getByRole('button', { name: 'Save network settings', exact: true }).click();
			await page.getByRole('dialog').waitFor({ state: 'detached' });
			await page.getByRole('alert').filter({ hasText: 'Settings were saved, but the roaming service could not reload.' }).waitFor();
			assert.deepEqual(await page.evaluate(() => mock.operations.at(-1)), {
				method: 'network_save', args: ['ssid_main', true, 120, 600]
			});
			const reads = await page.evaluate(() => mock.configCalls);
			await page.evaluate(() => {
				mock.data.peers[0].roaming = [{ ssid: 'Local Wi-Fi', state: 'active', age: 3,
					updated_at: 1762900000, local_applied: true }];
				mock.now += 16000;
				return pollOverview();
			});
			assert.equal(await page.getByText('Roaming enabled', { exact: true }).count(), 1);
			assert.equal(await page.getByText('Updated 3 seconds ago', { exact: true }).count(), 1);
			assert.equal(await page.locator('.wrtmesh-roaming-state[data-state="active"]').count(), 1);
			assert.equal(await page.evaluate(() => mock.configCalls), reads, 'status polling reuses sampled data without configuration RPC');
			assert.deepEqual(errors, []);
			await page.close();
		}
		{
			const value = peer('11', 'Office', 'fresh', []);
			value.ssids = ['Removed SSID'];
			const { page, errors } = await harness(browser, { data: mesh([value]), writable: true });
			await page.evaluate(() => renderManagement());
			await page.getByRole('button', { name: 'Edit', exact: true }).click();
			const dialog = page.getByRole('dialog');
			assert.equal(await dialog.getByLabel('Allow roaming for Removed SSID', { exact: true }).isChecked(), true);
			assert.equal(await dialog.getByText('This SSID is no longer configured locally.', { exact: true }).count(), 1);
			await dialog.getByLabel('Allow roaming for Removed SSID', { exact: true }).uncheck();
			await dialog.getByRole('button', { name: 'Save peer', exact: true }).click();
			await page.getByRole('dialog').waitFor({ state: 'detached' });
			assert.deepEqual(await page.evaluate(() => mock.operations.at(-1).args.at(-1)), [], 'explicit empty selection removes dormant policy');
			assert.deepEqual(errors, []);
			await page.close();
		}
		{
			const value = peer('11', 'Office', 'fresh', []);
			const states = ['pending', 'disabled', 'unavailable', 'stale', 'mismatch', 'unsupported', 'error'];
			const reasons = ['identity_pending', 'local_disabled', 'peer_unreachable', 'peer_reports_stale', 'identity_mismatch', 'peer_upgrade_required', 'apply_failed'];
			value.roaming = states.map((state, index) => ({ ssid: 'Network ' + index, state, reason: reasons[index], age: index, local_applied: false }));
			const { page, errors } = await harness(browser, { data: mesh([value]), mobile: true });
			await page.evaluate(() => renderManagement());
			for (const state of states)
				assert.equal(await page.locator('.wrtmesh-roaming-state[data-state="' + state + '"]').count(), 1, state);
			assert.equal(await page.getByText('Roaming enabled', { exact: true }).count(), 0);
			for (const label of ['Waiting for peer IP and MAC verification', 'Local assistance is disabled', 'Peer is unreachable', 'Peer neighbor reports expired', 'Peer IP and MAC do not match', 'Upgrade the peer to use automatic SSID roaming', 'Could not apply neighbor reports'])
				assert.equal(await page.getByText(label, { exact: true }).count(), 1, label);
			assert.equal(await page.locator('.wrtmesh-roaming-network').getByText('Office (192.168.50.11)', { exact: true }).count(), states.length);
			const width = await page.locator('.wrtmesh-roaming-network').first().evaluate(node => node.getBoundingClientRect().width);
			assert(width <= 390, 'SSID state card fits a mobile viewport');
			await page.evaluate(() => {
				mock.data.peers[0].roaming[0] = { ssid: 'Network 0', state: 'unavailable', reason: 'peer_ssid_missing' };
				mock.now += 16000;
				return pollOverview();
			});
			assert.equal(await page.getByText('The peer has not provided roaming information for this SSID', { exact: true }).count(), 1);
			assert.equal(await page.getByText('The peer does not offer this SSID', { exact: true }).count(), 0);
			assert.deepEqual(errors, []);
			await page.close();
		}
		{
			const value = peer('11', 'Office AP name', 'fresh', [
				station('31', { name: 'Named client', ipv4: '192.168.50.152' }),
				station('32', { ipv4: '192.168.50.151' }),
				station('34', {}), station('40', {}),
				station('aa', { links: [{ id: 0, mac: '02:00:00:00:02:bb' }] }),
				station('ab', { ipv4: '192.0.2.44' }),
				station('35', { mld: '02:00:00:00:02:35', links: [{ id: 0, mac: '02:00:00:00:02:33', bssid: '02:00:00:00:04:33' }] })
			]);
			const { page, errors } = await harness(browser, { data: mesh([value]), mobile: true });
			const labels = await page.locator('.wrtmesh-client-table .wrtmesh-host').allTextContents();
			assert(labels.some(label => label.startsWith('Named client')), 'reported client hostname takes priority over its IP');
			assert(labels.includes('192.168.50.151'), 'known client IPv4 is shown when hostname is absent');
			assert(labels.includes('192.168.50.153'), 'MLD link aliases can resolve host hint IPv4');
			assert(labels.includes('笔记本 <b>'), 'a link hostname takes precedence over the vendor and stays literal');
			assert(labels.includes('Vendor192.0.2.44'), 'a vendor hint keeps the address visible');
			assert(labels.includes('fd00::34'), 'IPv6 is used when no name or IPv4 is known');
			assert(labels.includes('?'), 'truly unknown client stays compact');
			assert(!labels.some(label => label.includes('Office AP name') || label.includes('02:00:00')), 'AP name and MAC never replace client identity');
			const unknown = page.locator('.wrtmesh-client-table [data-client]').filter({ has: page.locator('.wrtmesh-host').filter({ hasText: /^\?$/ }) });
			assert.match(await unknown.textContent(), /02:00:00:00:02:40/i, 'unknown name/IP still has a visible MAC');
			await assertFlatClients(page);
			await page.evaluate(() => renderManagement());
			const meshLabels = await page.locator('.wrtmesh-host').allTextContents();
			for (const label of ['Named client', '笔记本 <b>', 'Vendor192.0.2.44', '192.168.50.151', '192.168.50.153', 'fd00::34', '?'])
				assert(meshLabels.some(value => value.startsWith(label)), 'Mesh Host shares client fallback: ' + label);
			await assertFlatClients(page);
			await page.evaluate(async () => {
				delete (await network.getHostHints()).getVendorByMACAddr;
				await renderManagement();
			});
			const stockLabels = await page.locator('.wrtmesh-host').allTextContents();
			assert(stockLabels.includes('192.0.2.44'), 'stock LuCI without vendor lookup still shows the IP');
			assert(stockLabels.includes('笔记本 <b>'), 'stock LuCI still resolves link hostnames');
			assert.deepEqual(errors, []);
			await page.close();
		}

		if (scripts.legacyWifi) {
			const { page, errors } = await harness(browser, { data: mesh(peers), legacyWifi: true });
			assert.equal(await page.getByRole('img', { name: 'Mesh topology' }).count(), 1);
			assert.equal(await page.locator('#wifi_assoclist_table tr').count(), 2);
			assert.deepEqual(errors, []);
			await page.close();
		}
		await presentationAcceptance(browser);
		await capturePresentation(browser);
		console.log('Chromium passed compact Overview/Mesh client tables, seven responsive widths, empty mobile tables, stock Wi-Fi, SSID selection, polling and failure states.');
	} finally {
		await browser.close();
	}
})().catch(error => { console.error(error); process.exitCode = 1; });
