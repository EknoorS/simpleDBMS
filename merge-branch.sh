#! /bin/bash
CURR=$(git branch --show-current);
git checkout $1 &&
git pull &&
git checkout $CURR &&
git merge $1
