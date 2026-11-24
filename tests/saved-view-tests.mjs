import * as Storage from '../todo-md@ertugrulsefal.github.com/storage.js';
import {
    SAVED_VIEW_DEFAULTS, selectSavedViewTasks,
} from '../todo-md@ertugrulsefal.github.com/savedViews.js';

export function testSavedViews(record) {
    const daily = '@repeat(every=1d,by=due,anchor=2026-12-01)';
    const content = [
        '# Task list',
        '',
        '## Work',
        `- [ ] Same @due(2026-12-04 at 10:00) @starred(1) ${daily}`,
        `- [ ] Early @due(2026-12-01) ${daily}`,
        '- [ ] Every other day @due(2026-12-10) @starred(1) @repeat(every=2d,by=due,anchor=2026-12-10)',
        '- [ ] Undated @start(2026-12-05) @starred(1) @repeat(every=1d,by=start,anchor=2026-12-05)',
        `- [x] Completed @due(2026-12-03) @starred(1) ${daily}`,
        '## Home',
        `- [ ] Same @due(2026-12-04 at 10:00) @starred(1) ${daily}`,
        '- [ ] Midnight @due(2026-12-04)',
        '- [ ] Duplicate due @due(2026-11-01) @due(2026-12-01)',
        '- [ ] Unscheduled',
        '- [ ] Monthly @due(2026-12-06) @starred(1) @repeat(every=1mo,by=due,anchor=2026-12-06)',
        '- [ ] Invalid repeat @repeat(every=01d,by=due,anchor=2026-12-04)',
        `- [ ] Duplicate repeat @due(2026-02-30) ${daily} ${daily}`,
        '- [ ] Duplicate star @starred(1) @starred(1)',
        '## Outside',
        `- [ ] Outside daily @due(2026-11-11) @starred(1) ${daily}`,
        '##',
        '- [ ] Unnamed category',
        '## Broken',
        `- [ ] Missing required date ${daily}`,
        `- [ ] Duplicate required date @due(2026-12-01) @due(2026-12-02) ${daily}`,
        `- [ ] Invalid required date @due(2026-02-30) ${daily}`,
        '',
    ].join('\n');
    const document = Storage.parseDocument(content);
    const sections = Storage.renderSections(document);
    const originalDocument = JSON.stringify(document);
    const originalSections = JSON.stringify(sections);
    const workAndHome = {categories: ['Work', 'Home']};
    function select(options) {
        return selectSavedViewTasks(sections, {...SAVED_VIEW_DEFAULTS, ...options});
    }
    function check(label, options, expected) {
        const actual = select(options).map(({task}) => task.index);
        record(`saved views: ${label}`, String(actual) === String(expected),
            `expected [${expected}], received [${actual}]`);
    }

    check('category choices OR, different filters AND',
        {...workAndHome, repeat: 'daily', star: 'starred', completion: 'open', sort: 'due-asc', starredFirst: true},
        [3, 9, 6]);
    check('category names are exact, including a bare heading', {categories: ['work', '']}, [20]);
    check('a selected missing category does not become unrestricted', {categories: ['Missing']}, []);
    check('a missing category does not hide other selected categories',
        {categories: ['Missing', 'Outside']}, [18]);
    check('empty category selection includes tasks from all categories',
        {repeat: 'daily', completion: 'open'}, [3, 4, 6, 9, 18]);
    check('completed filter intersects with the other filters',
        {...workAndHome, repeat: 'daily', star: 'starred', completion: 'completed'}, [7]);
    check('repeating includes valid multi-day and monthly schedules', {repeat: 'repeating'},
        [3, 4, 5, 6, 7, 9, 13, 18]);
    check('non-repeating matches tasks without the repeat tag', {...workAndHome, repeat: 'non-repeating'},
        [10, 11, 12, 16]);
    check('duplicate star does not match the starred filter', {...workAndHome, star: 'starred'},
        [3, 5, 6, 7, 9, 13]);
    check('unstarred follows the task row star state', {...workAndHome, star: 'unstarred'},
        [4, 10, 11, 12, 14, 15, 16]);
    check('file order remains the default', workAndHome, [3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16]);
    check('stars combine with file order', {...workAndHome, starredFirst: true},
        [3, 5, 6, 7, 9, 13, 4, 10, 11, 12, 14, 15, 16]);
    check('ascending due uses local time, file ties and undated-last',
        {...workAndHome, sort: 'due-asc'}, [4, 7, 10, 3, 9, 13, 5, 6, 11, 12, 14, 15, 16]);
    check('descending due still uses file ties and undated-last',
        {...workAndHome, sort: 'due-desc'}, [5, 13, 3, 9, 10, 7, 4, 6, 11, 12, 14, 15, 16]);
    check('stars combine with ascending due', {...workAndHome, sort: 'due-asc', starredFirst: true},
        [7, 3, 9, 13, 5, 4, 10, 6, 11, 12, 14, 15, 16]);
    check('stars combine with descending due', {...workAndHome, sort: 'due-desc', starredFirst: true},
        [5, 13, 3, 9, 7, 10, 4, 6, 11, 12, 14, 15, 16]);

    const sources = new Map(sections.flatMap(({name, tasks}) => tasks.map(task => [task, name])));
    const sorted = select({sort: 'due-desc', starredFirst: true});
    record('saved views: returned rows retain original task identity and category',
        sorted.every(({task, categoryName}) => sources.get(task) === categoryName));
    record('saved views: selecting and sorting preserves source sections and document',
        JSON.stringify(sections) === originalSections && JSON.stringify(document) === originalDocument);
}
