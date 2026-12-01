"""PRs always run fast validation; expensive tests are explicitly opt-in."""
def select_scope(event, manual=''):
    if event == 'pull_request':
        return 'fast'
    if event == 'push':
        return 'deploy'
    if event == 'schedule':
        return 'full'
    if event == 'workflow_dispatch' and manual in ('fast','full'):
        return manual
    raise ValueError(f'Unsupported CI event or suite: {event!r}, {manual!r}')
if __name__ == '__main__':
    import sys
    print(select_scope(*sys.argv[1:]))
