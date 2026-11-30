function normalize(value) {
    return value.toLowerCase().trim().replace(/\s+/g, ' ');
}

export function fuzzyScore(query, value) {
    query = normalize(query);
    value = normalize(value);

    if (!query)
        return 0;
    if (!value)
        return null;
    if (value === query)
        return 10000;
    if (value.startsWith(query))
        return 8000 - value.length;

    const substringIndex = value.indexOf(query);
    if (substringIndex !== -1)
        return 6000 - substringIndex * 10 - value.length;

    let score = 0;
    let valueIndex = -1;
    let consecutive = 0;
    for (const character of query) {
        const matchIndex = value.indexOf(character, valueIndex + 1);
        if (matchIndex === -1)
            return null;

        const gap = matchIndex - valueIndex - 1;
        consecutive = gap === 0 ? consecutive + 1 : 0;
        score += 20 + consecutive * 8 - gap;
        if (matchIndex === 0 || /[\s_-]/.test(value[matchIndex - 1]))
            score += 15;
        valueIndex = matchIndex;
    }

    return score - (value.length - query.length) / 10;
}

export function rank(commands, query) {
    query = normalize(query);
    if (!query) {
        return [...commands].sort((left, right) =>
            left.label.localeCompare(right.label));
    }

    return commands
        .map(command => {
            const labelScore = fuzzyScore(query, command.label);
            const idScore = fuzzyScore(query, command.id.replaceAll('-', ' '));
            const scores = [labelScore, idScore === null ? null : idScore - 5]
                .filter(score => score !== null);
            return {
                command,
                score: scores.length > 0 ? Math.max(...scores) : null,
            };
        })
        .filter(result => result.score !== null)
        .sort((left, right) => right.score - left.score ||
            left.command.label.localeCompare(right.command.label))
        .map(result => result.command);
}
