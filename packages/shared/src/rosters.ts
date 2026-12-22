export interface SquadPlayer {
  name: string;
  role: 'batter' | 'allrounder' | 'keeper' | 'bowler';
}

export interface TeamRoster {
  name: string;
  short: string;
  players: SquadPlayer[];
}

export const DEMO_TEAM_A: TeamRoster = {
  name: 'Mumbai Mariners',
  short: 'MM',
  players: [
    { name: 'Aarav Kulkarni', role: 'batter' },
    { name: 'Zayan Merchant', role: 'keeper' },
    { name: 'Kabir Deshmukh', role: 'batter' },
    { name: 'Rohan Nair', role: 'batter' },
    { name: 'Devansh Joshi', role: 'allrounder' },
    { name: 'Neil Fernandes', role: 'allrounder' },
    { name: 'Vihaan Rao', role: 'bowler' },
    { name: 'Pranav Shetty', role: 'bowler' },
    { name: 'Ishaan Verma', role: 'bowler' },
    { name: 'Samarth Iyer', role: 'bowler' },
    { name: 'Tushar Patel', role: 'bowler' },
  ],
};

export const DEMO_TEAM_B: TeamRoster = {
  name: 'Bengaluru Blazers',
  short: 'BB',
  players: [
    { name: 'Vivaan Hegde', role: 'batter' },
    { name: 'Arjun Gowda', role: 'keeper' },
    { name: 'Kian Menon', role: 'batter' },
    { name: 'Siddharth Bhat', role: 'batter' },
    { name: 'Nikhil Murthy', role: 'allrounder' },
    { name: 'Aditya Kamath', role: 'allrounder' },
    { name: 'Raghav Pai', role: 'bowler' },
    { name: 'Karthik Shenoy', role: 'bowler' },
    { name: 'Harshith Raj', role: 'bowler' },
    { name: 'Manav Acharya', role: 'bowler' },
    { name: 'Yashas Kini', role: 'bowler' },
  ],
};
