#!/usr/bin/env python3
"""复核 3.0 至 3.8 的角色与忆灵技能。复用 2.x 的通用读表和离线校验。"""
if __package__:
    from .penacony import THIRD, main
else:
    from penacony import THIRD, main

if __name__ == '__main__':
    main(THIRD)
