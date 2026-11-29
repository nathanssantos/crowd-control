export const CHROME_TAB = 296160546;
export const LOGIN_PAGE = 'https://the-internet.herokuapp.com/login';

export const CHROME_NAVIGATE = 'Navigated to https://the-internet.herokuapp.com/login';

export const CHROME_READ_PAGE = `link "The Internet: home" [ref_1] href="/"
textbox "Username" [ref_2] type="text"
textbox "Password" [ref_3] type="password"
button [ref_4] type="submit"
link "Elemental Selenium" [ref_5] href="https://elementalselenium.com/"
link "Sauce Labs" [ref_6] href="https://saucelabs.com/"

Viewport: 1800x929`;

export const CHROME_FIND = `ref_3 textbox "Password"
ref_4 button "Login"
ref_19 label "Password"`;

export const CHROME_TABS_CONTEXT = `{"availableTabs":[{"tabId":296160546,"title":"The Internet","url":"https://the-internet.herokuapp.com/login"}],"selectedTabId":296160546,"tabGroupId":157561478}

Tab Context:`;

export const PLAYWRIGHT_NAVIGATE = `### Ran Playwright code
\`\`\`js
await page.goto('https://the-internet.herokuapp.com/login');
\`\`\`
### Page
- Page URL: https://the-internet.herokuapp.com/login
- Page Title: The Internet
- Console: 1 errors, 0 warnings
### Snapshot
- [Snapshot](.playwright-mcp/page-2026-11-29T01-34-00-207Z.yml)
### Events
- New console entries: .playwright-mcp/console-2026-11-29T01-33-58-517Z.log#L1-L2`;

export const PLAYWRIGHT_SNAPSHOT = `### Page
- Page URL: https://the-internet.herokuapp.com/login
- Page Title: The Internet
- Console: 2 errors, 0 warnings
### Snapshot
\`\`\`yaml
- generic [active] [ref=e1]:
  - link "Skip to content" [ref=e2] [cursor=pointer]:
    - /url: "#content"
  - 'link "The Internet: home" [ref=e3] [cursor=pointer]':
    - /url: /
    - text: The Internet powered by Sauce Labs
  - region "Messages" [ref=e5]
  - main [ref=e7]:
    - generic [ref=e8]:
      - heading "Login Page" [level=2] [ref=e9]
      - heading [level=4] [ref=e10]:
        - text: This is where you can log into the secure area. Enter
        - emphasis [ref=e11]: tomsmith
        - text: for the username and
        - emphasis [ref=e12]: SuperSecretPassword!
        - text: for the password. If the information is wrong you should see error messages.
      - generic [ref=e13]:
        - generic [ref=e15]:
          - generic [ref=e16] [cursor=pointer]: Username
          - textbox "Username" [ref=e17]
        - generic [ref=e19]:
          - generic [ref=e20] [cursor=pointer]: Password
          - textbox "Password" [ref=e21]
        - button " Login" [ref=e22] [cursor=pointer]
  - contentinfo [ref=e24]:
    - generic [ref=e26]:
      - text: Powered by
      - link "Elemental Selenium" [ref=e27] [cursor=pointer]:
        - /url: https://elementalselenium.com/
      - text: and
      - link "Sauce Labs" [ref=e28] [cursor=pointer]:
        - /url: https://saucelabs.com/
\`\`\`
### Events
- New console entries: .playwright-mcp/console-2026-11-29T01-33-58-517Z.log#L3`;
